/* Etsy Tracker yerel panel. Tek sayfa, çerçevesiz; durum dosyasıyla /api/state üzerinden konuşur. */
(function () {
  'use strict';

  var C = window.TrackerCore;
  var THEME_KEY = 'etsy-tracker-theme';
  var STORE_KEY = 'etsy-tracker-panel-store';

  var state = null;
  var config = null;
  var imagesInfo = null;
  var pubInfo = null;
  var selectedStoreId = null;
  var timersStarted = false;
  var saveChain = Promise.resolve();
  var pkgNameTouched = false;
  var archiveState = { rangeStart: 1, currency: '₺' };
  var celebratePkgId = null;
  var lastPublishSig = '';
  var lastImagesSig = '';
  var lastPillSig = '';
  var syncTick = 0;

  var topbarEl = document.getElementById('topbar');
  var mainEl = document.getElementById('main');
  var publishCard = document.getElementById('publish-card');
  var imagesCard = document.getElementById('images-card');
  var shareNumberInput = document.getElementById('share-number');
  var shareMessageBox = document.getElementById('share-message');
  var shareSendBtn = document.getElementById('share-send');
  var shareChip = document.getElementById('share-chip');
  var shareNote = document.getElementById('share-note');

  var ICONS = {
    lamp: '<svg viewBox="0 0 28 28" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true" focusable="false"><rect x="2" y="2" width="11" height="11" rx="2" fill="var(--color-dusty-pink)"/><rect x="15" y="2" width="11" height="11" rx="2" fill="var(--color-dusty-blue)"/><rect x="2" y="15" width="11" height="11" rx="2" fill="var(--color-dusty-orange)"/><rect x="15" y="15" width="11" height="11" rx="2" fill="var(--color-dusty-yellow)"/></svg>',
    sun: '<svg class="theme-icon theme-icon--sun" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
    moon: '<svg class="theme-icon theme-icon--moon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z"/></svg>',
    settings: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></svg>',
    plus: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M12 5v14M5 12h14"/></svg>',
    undo: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg>'
  };

  /* ---------- yardımcılar ---------- */

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function sid(value) {
    return String(value).replace(/[^a-zA-Z0-9_-]/g, '-');
  }

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function api(url, opts) {
    var options = Object.assign({ cache: 'no-store' }, opts || {});
    options.headers = Object.assign({ 'Content-Type': 'application/json' }, options.headers || {});
    return fetch(url, options).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) {
        if (!res.ok) {
          var err = new Error(body && body.error ? body.error : 'İstek başarısız oldu (' + res.status + ').');
          err.status = res.status;
          throw err;
        }
        return body;
      });
    });
  }

  function toast(message, kind) {
    var stack = document.getElementById('toast-stack');
    if (!stack) return;
    while (stack.children.length >= 3) stack.removeChild(stack.firstChild);
    var el = document.createElement('div');
    el.className = 'toast';
    if (kind) el.setAttribute('data-kind', kind);
    el.textContent = message;
    stack.appendChild(el);
    window.setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 3400);
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }).catch(function () { return false; });
    }
    return Promise.resolve(false);
  }

  function currentStore() {
    if (!state) return null;
    var stores = state.stores || [];
    var found = stores.filter(function (s) { return s.id === selectedStoreId; })[0];
    if (!found && stores.length) {
      selectedStoreId = stores[0].id;
      found = stores[0];
    }
    return found || null;
  }

  function selectStore(id) {
    selectedStoreId = id;
    try { localStorage.setItem(STORE_KEY, id); } catch (e) { /* yok */ }
  }

  function currencyOf(pkg, settings) {
    return (pkg && pkg.currency) || (settings && settings.currency) || '₺';
  }

  function nowIso() { return new Date().toISOString(); }
  function todayKey() { return C.dayKey(new Date()); }

  /** 'YYYY-MM-DD' → seçilen günün yerel öğlen vakti ISO'su (İstanbul günüyle çakışması için) */
  function isoFromDateInput(value, hour) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
    if (!m) return null;
    var h = typeof hour === 'number' ? hour : 12;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), h, 0, 0).toISOString();
  }

  function dateInputFromIso(iso) {
    return iso ? C.dayKey(iso) : todayKey();
  }

  function round1(n) {
    return Math.round((Number(n) || 0) * 10) / 10;
  }

  /* ---------- tema ---------- */

  function currentTheme() {
    return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  }

  function updateThemeButton() {
    var btn = document.getElementById('theme-toggle');
    if (!btn) return;
    var label = currentTheme() === 'dark' ? 'Açık temaya geç' : 'Karanlık temaya geç';
    btn.setAttribute('aria-label', label);
    btn.setAttribute('title', label);
  }

  function toggleTheme() {
    var next = currentTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* yok */ }
    updateThemeButton();
  }

  /* ---------- kaydetme kuyruğu ---------- */

  function queueSave() {
    var snapshot = JSON.parse(JSON.stringify(state));
    saveChain = saveChain.then(function () {
      return api('/api/state', { method: 'PUT', body: JSON.stringify(snapshot) }).then(function (data) {
        if (state) state.updatedAt = data.state.updatedAt;
        if (data.publish) {
          pubInfo = data.publish;
          renderPublish();
        }
      });
    }).catch(function (err) {
      toast('Kaydedilemedi: ' + (err && err.message ? err.message : 'bilinmeyen hata'), 'error');
    });
    return saveChain;
  }

  /* ---------- üst çubuk ---------- */

  function renderTopbar() {
    var stores = state.stores || [];
    var current = currentStore();
    var tabs = stores.map(function (s) {
      return '<button class="store-tab" type="button" data-action="select-store" data-store-id="' + esc(s.id) + '" aria-pressed="' + (current && s.id === current.id ? 'true' : 'false') + '">' + esc(s.name) + '</button>';
    }).join('');
    topbarEl.innerHTML =
      '<div class="topbar__inner">' +
        '<div class="brand"><span class="brand__mark">' + ICONS.lamp + '</span><span class="brand__name">Etsy Tracker</span><span class="brand__tag">Yerel panel</span></div>' +
        '<nav class="topbar__tabs" aria-label="Mağazalar">' + (tabs || '<span class="brand__tag">Henüz mağaza yok</span>') + '</nav>' +
        '<div class="topbar__actions">' +
          '<button class="publish-pill" type="button" id="publish-pill" data-action="focus-publish" data-state="idle" title="Yayın durumuna git"><span class="dot" aria-hidden="true"></span><span class="publish-pill__text" id="publish-pill-text">Hazır</span></button>' +
          '<button class="icon-btn" type="button" id="theme-toggle" data-action="toggle-theme">' + ICONS.sun + ICONS.moon + '</button>' +
          '<button class="icon-btn" type="button" data-action="open-settings" aria-label="Ayarlar" title="Ayarlar">' + ICONS.settings + '</button>' +
        '</div>' +
      '</div>';
    lastPillSig = '';
    updateThemeButton();
    renderPublishPill();
  }

  /* ---------- ana sütun ---------- */

  function renderMain() {
    var settings = state.settings || {};
    var store = currentStore();
    if (!store) {
      mainEl.innerHTML =
        '<div class="page-head"><div><h1 class="page-title">Etsy Tracker</h1><p class="page-sub">Kişisel paket takibi</p></div></div>' +
        '<div class="empty-box">' +
          '<p class="empty-box__title">İlk mağazanı ekle</p>' +
          '<p class="empty-box__text">MarryHome gibi bir mağaza adı yeter. Paketler, ürün rafı ve arşiv o mağazaya bağlanır; sonra ilk paketini başlatabilirsin.</p>' +
          '<button class="btn btn--primary" type="button" data-action="open-settings">Ayarlardan mağaza ekle</button>' +
        '</div>';
      return;
    }
    var active = C.activePackages(state, store.id);
    var archived = C.archivedPackages(state, store.id);
    var html = '';
    html += '<div class="page-head">' +
      '<div><h1 class="page-title">' + esc(store.name) + '</h1>' +
      '<p class="page-sub">' + esc(active.length ? active.length + ' aktif paket, ' + archived.length + ' arşivde' : (archived.length ? archived.length + ' paket arşivde, aktif paket yok' : 'Henüz paket yok')) + '</p></div>' +
      '<button class="btn btn--primary" type="button" data-action="new-package">' + ICONS.plus + ' Yeni paket başlat</button>' +
      '</div>';
    if (!active.length) {
      html += '<div class="empty-box">' +
        '<p class="empty-box__title">Bu mağazada aktif paket yok</p>' +
        '<p class="empty-box__text">Yeni bir paket başlattığında sayaç, ürün rafı ve notlar arkadaş sayfasında görünmeye başlar.</p>' +
        '<button class="btn btn--primary" type="button" data-action="new-package">' + ICONS.plus + ' Yeni paket başlat</button>' +
        '</div>';
    }
    active.forEach(function (pkg) { html += activeCardHtml(pkg, settings); });
    html += archiveSectionHtml(store, archived, settings);
    mainEl.innerHTML = html;
  }

  function paceLine(pkg, d) {
    if (d.isComplete) return 'Hedefe ulaşıldı. Yeni paket başlatınca sayaç sıfırdan başlar.';
    var pace = C.paceOf(pkg);
    if (!pace.windowTotal || !pace.etaKey) return 'Son 7 günde yükleme görünmüyor; tempo için yeni bir kayıt gerekiyor.';
    return 'Son haftanın temposu günde ' + C.formatNumber(round1(pace.dailyRate)) + ' ürün, tahmini bitiş ' + C.formatLongDate(pace.etaKey) + ' (' + pace.daysLeft + ' gün kaldı).';
  }

  function lastAction(pkg) {
    var entries = (pkg.entries || []).map(function (e, i) { return { e: e, i: i }; })
      .sort(function (a, b) { return (new Date(a.e.at) - new Date(b.e.at)) || (a.i - b.i); });
    var notes = (pkg.notes || []).map(function (n, i) { return { n: n, i: i }; })
      .sort(function (a, b) { return (new Date(a.n.at) - new Date(b.n.at)) || (a.i - b.i); });
    var le = entries.length ? entries[entries.length - 1].e : null;
    var ln = notes.length ? notes[notes.length - 1].n : null;
    if (!le && !ln) return null;
    if (le && (!ln || new Date(le.at) >= new Date(ln.at))) return { type: 'entry', item: le };
    return { type: 'note', item: ln };
  }

  function describeAction(a) {
    if (!a) return '';
    if (a.type === 'note') {
      var t = a.item.text;
      if (t.length > 24) t = t.slice(0, 24) + '…';
      return 'not: “' + t + '”';
    }
    var e = a.item;
    var sign = e.count > 0 ? '+' + e.count : String(e.count);
    var day = C.dayKey(e.at) === todayKey() ? 'bugün' : C.formatShortDate(e.at);
    if (e.kind === 'correction') return 'düzeltme ' + sign + ' (' + day + ')';
    return sign + ' yükleme (' + day + ')';
  }

  function activeCardHtml(pkg, settings) {
    var id = sid(pkg.id);
    var d = C.derivePackage(pkg);
    var currency = currencyOf(pkg, settings);
    var last = lastAction(pkg);
    var scale = Math.max(0, Math.min(1, d.percentExact / 100));
    var html = '<article class="pkg-card' + (d.isComplete ? ' pkg-card--done' : '') + '" data-pkg-id="' + esc(pkg.id) + '" aria-labelledby="pkg-title-' + id + '">';

    html += '<header class="pkg-card__head">' +
      '<div class="pkg-card__title-wrap">' +
        '<h2 class="pkg-card__name" id="pkg-title-' + id + '">' + esc(pkg.name) + '</h2>' +
        '<p class="pkg-card__meta">Hedef ' + esc(C.formatNumber(pkg.target)) + ' ürün · Ürün başı ' + esc(C.formatMoney(pkg.unitPrice, currency)) + ' · Başlangıç ' + esc(C.formatShortDate(pkg.startedAt)) + '</p>' +
      '</div>' +
      '<div class="pkg-card__head-actions">' +
        (d.isComplete ? '<span class="chip chip--done">Tamamlandı</span>' : '<span class="chip">%' + d.percent + '</span>') +
        '<button class="btn btn--ghost btn--sm" type="button" data-action="edit-package" data-pkg-id="' + esc(pkg.id) + '">Düzenle</button>' +
      '</div>' +
    '</header>';

    html += '<div class="pkg-card__stats">' +
      '<div class="stat-main">' +
        '<p class="stat-main__label">Yüklenen ürün</p>' +
        '<p class="stat-main__figure"><span class="stat-main__count">' + esc(C.formatNumber(d.uploaded)) + '</span><span class="stat-main__target">/ ' + esc(C.formatNumber(d.target)) + '</span></p>' +
      '</div>' +
      '<div class="stat-money">' +
        '<p class="stat-money__label">Kazanç</p>' +
        '<p class="stat-money__value">' + esc(C.formatMoney(d.earned, currency)) + '</p>' +
        '<p class="stat-money__sub">Paket değeri ' + esc(C.formatMoney(d.packageValue, currency)) + ' · Kalan ' + esc(C.formatNumber(d.remaining)) + ' ürün</p>' +
      '</div>' +
    '</div>';

    html += '<div class="bar" role="img" aria-label="Paketin yüzde ' + d.percent + '’i tamamlandı"><span class="bar__fill" style="transform: scaleX(' + scale.toFixed(4) + ')"></span></div>';
    html += '<p class="pkg-card__eta">' + esc(paceLine(pkg, d)) + '</p>';

    if (d.isComplete) {
      var digits = C.whatsappDigits(config.whatsappNumber);
      html += '<div class="complete-banner">' +
        '<div><p class="complete-banner__title">Bu paket tamamlandı</p>' +
        '<p class="complete-banner__text">' + esc(C.formatNumber(d.uploaded)) + ' ürün yüklendi, kazanç ' + esc(C.formatMoney(d.earned, currency)) + '. Arkadaşına haber verebilir ya da yeni pakete geçebilirsin.</p></div>' +
        '<div class="complete-banner__actions">' +
          '<button class="btn btn--wa btn--sm" type="button" data-action="share-package" data-pkg-id="' + esc(pkg.id) + '">WhatsApp’tan bildir</button>' +
          '<button class="btn btn--primary btn--sm" type="button" data-action="new-package">Yeni paket başlat</button>' +
        '</div>' +
      '</div>';
    }

    var todayValue = d.todayCount;
    html += '<div class="today">' +
      '<div class="today__head">' +
        '<div><p class="today__label">Bugün</p><p class="today__count"><strong>' + esc(C.formatNumber(d.todayCount)) + '</strong> ürün yüklendi</p></div>' +
        '<div class="today__quick" role="group" aria-label="Bugüne hızlı ekle">' +
          '<button class="btn btn--add" type="button" data-action="quick-add" data-count="1" data-pkg-id="' + esc(pkg.id) + '" aria-label="Bugüne 1 ürün ekle">+1</button>' +
          '<button class="btn btn--add" type="button" data-action="quick-add" data-count="5" data-pkg-id="' + esc(pkg.id) + '" aria-label="Bugüne 5 ürün ekle">+5</button>' +
          '<button class="btn btn--add" type="button" data-action="quick-add" data-count="10" data-pkg-id="' + esc(pkg.id) + '" aria-label="Bugüne 10 ürün ekle">+10</button>' +
        '</div>' +
      '</div>' +
      '<div class="today__tools">' +
        '<form class="correct" data-form="correction" data-pkg-id="' + esc(pkg.id) + '" novalidate>' +
          '<label class="correct__label" for="corr-' + id + '">Bugünkü toplamı düzelt</label>' +
          '<div class="correct__row">' +
            '<input class="input input--num" id="corr-' + id + '" type="number" inputmode="numeric" min="0" step="1" value="' + esc(todayValue) + '" aria-label="Bugünkü toplam">' +
            '<button class="btn btn--secondary btn--sm" type="submit">Uygula</button>' +
          '</div>' +
        '</form>' +
        '<button class="btn btn--ghost btn--sm" type="button" data-action="undo" data-pkg-id="' + esc(pkg.id) + '"' + (last ? '' : ' disabled') + '>' + ICONS.undo + (last ? ' Son işlemi geri al · ' + esc(describeAction(last)) : ' Geri alınacak işlem yok') + '</button>' +
      '</div>' +
      '<p class="today__hint">Düzeltme, bugünün toplamını yazdığın sayıya çeker; aradaki fark ayrı bir kayıt olarak eklenir.</p>' +
    '</div>';

    var notes = C.recentNotes(pkg, 4);
    html += '<div class="notes-block">' +
      '<form class="note-form" data-form="note" data-pkg-id="' + esc(pkg.id) + '" novalidate>' +
        '<label class="note-form__label" for="note-' + id + '">Bugüne kısa bir not</label>' +
        '<div class="note-form__row">' +
          '<input class="input" id="note-' + id + '" type="text" maxlength="280" placeholder="Örn. Kargo etiketleri yetişti, sahte çiçekler tamam." autocomplete="off">' +
          '<button class="btn btn--secondary" type="submit">Not ekle</button>' +
        '</div>' +
      '</form>';
    if (notes.length) {
      html += '<ul class="notes-list">' + notes.map(function (n) {
        return '<li class="note-row"><div class="note-row__body">' +
          '<time class="note-row__date" datetime="' + esc(n.date) + '">' + esc(C.formatShortDate(n.date)) + '</time>' +
          '<p class="note-row__text">' + esc(n.text) + '</p></div>' +
          '<button class="icon-x" type="button" data-action="delete-note" data-pkg-id="' + esc(pkg.id) + '" data-note-id="' + esc(n.id) + '" aria-label="Notu sil" title="Notu sil">×</button></li>';
      }).join('') + '</ul>';
    } else {
      html += '<p class="notes-empty">Henüz not yok. İstersen bugün için tek cümlelik bir not bırak.</p>';
    }
    html += '<p class="notes-block__hint">Arkadaş sayfasında en son 3 not görünür.</p>' +
    '</div>';

    html += '</article>';
    return html;
  }

  function archiveSectionHtml(store, archived, settings) {
    var html = '<section class="archive-block" aria-labelledby="archive-title">' +
      '<div class="block-head"><h2 id="archive-title">Arşiv</h2>' +
      '<button class="btn btn--secondary btn--sm" type="button" data-action="new-archive">' + ICONS.plus + ' Manuel arşiv kaydı</button></div>';
    if (!archived.length) {
      html += '<p class="archive-empty">Bu mağazada arşivde paket yok. Sistem öncesinde biten bir paketi elle ekleyebilirsin; tamamlanan paketler yeni paket başlatınca buraya kendiliğinden taşınır.</p>';
    } else {
      html += '<ul class="archive-list">' + archived.map(function (pkg) {
        var d = C.derivePackage(pkg);
        var currency = currencyOf(pkg, settings);
        var dateValue = pkg.archivedAt || pkg.completedAt || pkg.startedAt;
        return '<li class="archive-row">' +
          '<div class="archive-row__main">' +
            '<h3 class="archive-row__name">' + esc(pkg.name) + '</h3>' +
            '<p class="archive-row__meta">' + esc(dateValue ? C.formatLongDate(dateValue) : '') + ' · ' + esc(C.formatNumber(d.uploaded)) + ' ürün yüklendi · Ürün başı ' + esc(C.formatMoney(d.unitPrice, currency)) + (pkg.manual ? ' · Elle eklendi' : '') + '</p>' +
          '</div>' +
          '<div class="archive-row__side">' +
            '<p class="archive-row__total">' + esc(C.formatMoney(d.earned, currency)) + '</p>' +
            '<div class="archive-row__actions">' +
              '<button class="btn btn--ghost btn--sm" type="button" data-action="edit-archive" data-pkg-id="' + esc(pkg.id) + '">Düzenle</button>' +
              '<button class="btn btn--ghost btn--sm" type="button" data-action="delete-archive" data-pkg-id="' + esc(pkg.id) + '">Sil</button>' +
            '</div>' +
          '</div>' +
        '</li>';
      }).join('') + '</ul>';
    }
    html += '</section>';
    return html;
  }

  /* ---------- yayın kartı ---------- */

  var PUBLISH_LABELS = {
    idle: 'Hazır',
    pending: 'Sırada',
    publishing: 'Gönderiliyor',
    deploying: 'Yayına alınıyor',
    published: 'Yayında',
    error: 'Hata'
  };

  function renderPublishPill() {
    var pill = document.getElementById('publish-pill');
    var text = document.getElementById('publish-pill-text');
    if (!pill || !text || !pubInfo) return;
    var label = PUBLISH_LABELS[pubInfo.status] || 'Hazır';
    var sig = pubInfo.status + '|' + label;
    if (sig === lastPillSig) return;
    lastPillSig = sig;
    pill.setAttribute('data-state', pubInfo.status);
    text.textContent = label;
    pill.setAttribute('aria-label', 'Yayın durumu: ' + label);
  }

  function renderPublish(force) {
    if (!pubInfo) return;
    var sig = JSON.stringify(pubInfo) + '|' + (config.siteUrl || '');
    if (!force && sig === lastPublishSig) return;
    lastPublishSig = sig;
    renderPublishPill();

    var status = pubInfo.status || 'idle';
    var label = PUBLISH_LABELS[status] || 'Hazır';
    var busy = status === 'pending' || status === 'publishing' || status === 'deploying';
    var url = config.siteUrl || '';
    var history = (pubInfo.history || []).slice(-3).reverse();
    var html = '<div class="side-card__head"><h2 class="side-card__title" id="publish-title">Yayın durumu</h2>' +
      '<span class="chip' + (status === 'published' ? ' chip--done' : status === 'error' ? '' : ' chip--plain') + '">' + esc(label) + '</span></div>' +
      '<p class="pub-line" data-state="' + esc(status) + '"><span class="dot" aria-hidden="true"></span>' + esc(pubInfo.message || label) + '</p>';
    if (pubInfo.error) html += '<p class="pub-error">' + esc(pubInfo.error) + '</p>';
    html += '<dl class="meta-list">' +
      '<div class="meta-row"><dt>Son yayın</dt><dd>' + esc(pubInfo.publishedAt ? C.formatDateTime(pubInfo.publishedAt) : 'Henüz yok') + '</dd></div>' +
      '<div class="meta-row"><dt>Depo</dt><dd>' + esc((config.repo || '—') + ' · ' + (config.branch || 'main')) + '</dd></div>' +
      '</dl>';
    if (url) {
      html += '<div><a class="pub-link" href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(url) + '</a></div>';
    }
    html += '<div class="pub-actions">' +
      '<button class="btn btn--secondary btn--sm" type="button" data-action="retry-publish"' + (busy ? ' disabled' : '') + '>' + (status === 'error' ? 'Tekrar dene' : busy ? 'Yayınlanıyor…' : 'Şimdi yayınla') + '</button>' +
      '<a class="btn btn--ghost btn--sm" href="/preview/' + esc(config.slug) + '/" target="_blank" rel="noopener">Önizleme</a>' +
      '<button class="btn btn--ghost btn--sm" type="button" data-action="copy-link">Bağlantıyı kopyala</button>' +
      '</div>';
    if (history.length) {
      html += '<ul class="pub-history" aria-label="Son yayın adımları">' + history.map(function (h) {
        var t = new Date(h.at);
        return '<li><time datetime="' + esc(h.at) + '">' + esc(('0' + t.getHours()).slice(-2) + ':' + ('0' + t.getMinutes()).slice(-2)) + '</time><span>' + esc(h.message) + '</span></li>';
      }).join('') + '</ul>';
    }
    html += '<p class="field-hint">Her değişiklik kaydedilir ve birkaç saniye içinde kendiliğinden yayınlanır. Push için bu bilgisayardaki git oturumu kullanılır.</p>';
    publishCard.innerHTML = html;
  }

  /* ---------- görseller kartı ---------- */

  function renderImages(force) {
    if (!imagesInfo) return;
    var sig = JSON.stringify(imagesInfo);
    if (!force && sig === lastImagesSig) return;
    lastImagesSig = sig;
    var cache = imagesInfo.cache || { ready: 0, bytes: 0, scannedAt: null };
    var running = !!imagesInfo.running;
    var total = imagesInfo.total || 0;
    var done = imagesInfo.done || 0;
    var frac = total > 0 ? Math.max(0, Math.min(1, done / total)) : 0;
    var mb = (cache.bytes || 0) / (1024 * 1024);
    var errors = imagesInfo.errors || [];

    var html = '<div class="side-card__head"><h2 class="side-card__title" id="images-title">Ürün görselleri</h2><span class="chip chip--plain">760 px webp</span></div>' +
      '<div class="images-figure"><span class="images-figure__big">' + esc(C.formatNumber(cache.ready)) + ' görsel hazır</span><span class="images-figure__sub">' + esc(C.formatNumber(round1(mb))) + ' MB</span></div>';

    if (running) {
      html += '<div class="progress" role="progressbar" aria-label="Görseller taranıyor" aria-valuemin="0" aria-valuemax="' + esc(total) + '" aria-valuenow="' + esc(done) + '"><span class="progress__fill" style="transform: scaleX(' + frac.toFixed(4) + ')"></span></div>' +
        '<p class="pub-message">Taranıyor: ' + esc(done) + ' / ' + esc(total) + ' · üretilen ' + esc(imagesInfo.generated || 0) + ' · değişmeyen ' + esc(imagesInfo.unchanged || 0) + '</p>';
    } else if (imagesInfo.state === 'error' && errors.length) {
      html += '<p class="pub-error">' + esc(errors[errors.length - 1]) + '</p>';
    } else if (cache.scannedAt) {
      html += '<p class="pub-message">Son tarama: ' + esc(C.formatDateTime(cache.scannedAt)) + '. Yeni klasörler açılışta kendiliğinden eklenir.</p>';
    } else {
      html += '<p class="pub-message">Henüz tarama yapılmadı. “Taramayı başlat”a basınca klasördeki ürün görselleri hazırlanır.</p>';
    }

    html += '<p class="images-path">Klasör: ' + esc(imagesInfo.productDir || 'Ayarlardan seçilmedi') + '</p>' +
      '<div class="pub-actions">' +
        '<button class="btn btn--secondary btn--sm" type="button" data-action="sync-images"' + (running ? ' disabled' : '') + '>' + (running ? 'Taranıyor…' : 'Taramayı başlat') + '</button>' +
        '<button class="btn btn--ghost btn--sm" type="button" data-action="open-settings">Klasörü değiştir</button>' +
      '</div>' +
      '<p class="field-hint">Her <code>Ürün N</code> klasöründen <code>1.jpg</code> alınır; diğer klasörler yok sayılır. Kaynak dosya değişmedikçe yeniden üretilmez.</p>';
    imagesCard.innerHTML = html;
  }

  /* ---------- paylaşım ---------- */

  function shareMessageFor(pkg) {
    var store = C.storeById(state, pkg.storeId);
    var d = C.derivePackage(pkg);
    var pin = state.settings && state.settings.pin ? (config.pagePin || '') : '';
    return C.buildWhatsAppMessage({
      package: pkg,
      store: store,
      state: state,
      siteUrl: config.siteUrl || '',
      pin: pin,
      kind: d.isComplete ? 'complete' : 'status'
    });
  }

  function sharePrimary() {
    var store = currentStore();
    if (!store) return null;
    return C.activePackages(state, store.id)[0] || null;
  }

  function updateShare() {
    if (!state || !config) return;
    var pkg = sharePrimary();
    var digits = C.whatsappDigits(config.whatsappNumber);
    if (pkg) {
      shareMessageBox.value = shareMessageFor(pkg);
      shareSendBtn.disabled = false;
      shareSendBtn.setAttribute('data-pkg-id', pkg.id);
      var d = C.derivePackage(pkg);
      shareChip.textContent = d.isComplete ? 'Tamamlandı mesajı' : 'Durumu gönder';
      shareChip.className = 'chip' + (d.isComplete ? ' chip--done' : '');
    } else {
      shareMessageBox.value = 'Bu mağazada aktif paket yok. Yeni bir paket başlatınca gönderilecek mesaj burada hazırlanır.';
      shareSendBtn.disabled = true;
      shareSendBtn.removeAttribute('data-pkg-id');
      shareChip.textContent = 'Paket yok';
      shareChip.className = 'chip chip--plain';
    }
    if (digits) {
      shareNote.textContent = 'Numara kayıtlı (son 4 hane: ' + digits.slice(-4) + '). Düğme, mesajı hazır şekilde WhatsApp sohbetini açar.';
    } else {
      shareNote.textContent = 'Önce numaranı yazıp kaydet. Numara yalnızca bu bilgisayarda saklanır, siteye hiçbir zaman gönderilmez.';
    }
  }

  function openWhatsAppFor(pkg) {
    if (!pkg) { toast('Aktif paket yok.', 'error'); return false; }
    var digits = C.whatsappDigits(config.whatsappNumber);
    if (!digits) {
      toast('Önce WhatsApp numaranı yazıp kaydet.', 'error');
      var shareCard = document.getElementById('share-card');
      if (shareCard && shareCard.scrollIntoView) shareCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (shareNumberInput) shareNumberInput.focus();
      return false;
    }
    var url = C.whatsappLink(digits, shareMessageFor(pkg));
    window.open(url, '_blank', 'noopener');
    return true;
  }

  /* ---------- paket dialogu ---------- */

  function showFormError(id, message) {
    var el = document.getElementById(id);
    if (!el) return;
    if (message) { el.textContent = message; el.hidden = false; }
    else { el.textContent = ''; el.hidden = true; }
  }

  function openPkgDialog(mode, pkgId) {
    var form = document.getElementById('pkg-form');
    var store = currentStore();
    if (!store) { toast('Önce Ayarlar’dan bir mağaza ekle.', 'error'); openSettings(); return; }
    form.reset();
    showFormError('pkg-error', '');
    var nameEl = document.getElementById('pkg-name');
    var startEl = document.getElementById('pkg-start');
    var endEl = document.getElementById('pkg-end');
    var targetEl = document.getElementById('pkg-target');
    var priceEl = document.getElementById('pkg-price');
    var startedEl = document.getElementById('pkg-started');
    var currency = (state.settings && state.settings.currency) || '₺';
    document.getElementById('pkg-currency').textContent = currency;
    document.getElementById('pkg-mode').value = mode;
    document.getElementById('pkg-id').value = pkgId || '';
    var title = document.getElementById('pkg-dialog-title');
    var hint = document.getElementById('pkg-dialog-hint');
    var submit = document.getElementById('pkg-submit');
    var startedHint = document.getElementById('pkg-started-hint');

    if (mode === 'edit') {
      var pkg = C.packageById(state, pkgId);
      if (!pkg) return;
      title.textContent = 'Paketi düzenle';
      submit.textContent = 'Değişiklikleri kaydet';
      hint.textContent = 'Değişiklikler bu paketi hemen etkiler. Ürün başı fiyat yalnızca bu paket için geçerlidir; başka paketlerin fiyatı değişmez.';
      currency = currencyOf(pkg, state.settings);
      document.getElementById('pkg-currency').textContent = currency;
      nameEl.value = pkg.name;
      startEl.value = pkg.rangeStart;
      endEl.value = pkg.rangeEnd;
      targetEl.value = pkg.target;
      priceEl.value = pkg.unitPrice;
      startedEl.value = dateInputFromIso(pkg.startedAt);
      startedHint.textContent = 'Tempo hesabı bu tarihten başlar. Yüklenen ürünler ve notlar korunur.';
      pkgNameTouched = true;
    } else {
      var storePkgs = C.packagesForStore(state, store.id);
      var byRange = storePkgs.slice().sort(function (a, b) { return (Number(b.rangeEnd) || 0) - (Number(a.rangeEnd) || 0); })[0];
      var start = C.nextRangeStart(state, store.id);
      var target = byRange && Number(byRange.target) > 0 ? Number(byRange.target) : 100;
      title.textContent = 'Yeni paket başlat';
      submit.textContent = 'Paketi başlat';
      hint.textContent = store.name + ' mağazasında yeni bir paket açılır. Bu mağazada hedefe ulaşmış aktif paket varsa otomatik olarak arşive taşınır.';
      startEl.value = start;
      targetEl.value = target;
      endEl.value = start + target - 1;
      nameEl.value = C.estimateRangeName(start, target);
      priceEl.value = (state.settings && state.settings.defaultUnitPrice != null) ? state.settings.defaultUnitPrice : 20;
      startedEl.value = todayKey();
      startedHint.textContent = 'Tempo hesabı bu tarihten başlar. Varsayılan olarak bugün.';
      pkgNameTouched = false;
    }
    document.getElementById('pkg-dialog').showModal();
    nameEl.focus();
  }

  function resetPkgFormErrors() { showFormError('pkg-error', ''); }

  function submitPkgForm() {
    var mode = document.getElementById('pkg-mode').value;
    var pkgId = document.getElementById('pkg-id').value;
    var nameEl = document.getElementById('pkg-name');
    var startEl = document.getElementById('pkg-start');
    var endEl = document.getElementById('pkg-end');
    var targetEl = document.getElementById('pkg-target');
    var priceEl = document.getElementById('pkg-price');
    var startedEl = document.getElementById('pkg-started');

    var name = nameEl.value.trim();
    var start = Math.round(Number(startEl.value));
    var end = Math.round(Number(endEl.value));
    var target = Math.round(Number(targetEl.value));
    var price = Number(priceEl.value);
    var startedIso = isoFromDateInput(startedEl.value, 12);
    if (mode === 'new' && startedEl.value === todayKey()) startedIso = nowIso();

    if (!name) { showFormError('pkg-error', 'Pakete bir ad ver.'); nameEl.focus(); return; }
    if (!isFinite(start) || start < 1) { showFormError('pkg-error', 'Başlangıç ürünü 1 veya daha büyük olmalı.'); startEl.focus(); return; }
    if (mode === 'new') {
      if (!isFinite(target) || target < 1) { showFormError('pkg-error', 'Hedef ürün sayısı en az 1 olmalı.'); targetEl.focus(); return; }
      end = start + target - 1;
    } else {
      if (!isFinite(end) || !isFinite(target) || target < 1) { showFormError('pkg-error', 'Hedef ürün sayısı en az 1 olmalı.'); targetEl.focus(); return; }
      if (end < start) { showFormError('pkg-error', 'Bitiş ürünü başlangıçtan küçük olamaz.'); endEl.focus(); return; }
    }
    if (!isFinite(price) || price < 0) { showFormError('pkg-error', 'Ürün başı fiyat 0 veya daha büyük olmalı.'); priceEl.focus(); return; }
    if (!startedIso) { showFormError('pkg-error', 'Geçerli bir başlangıç tarihi seç.'); startedEl.focus(); return; }

    var store = currentStore();
    var currency = (state.settings && state.settings.currency) || '₺';
    var celebrationId = null;

    if (mode === 'new') {
      if (!store) { showFormError('pkg-error', 'Önce bir mağaza ekle.'); return; }
      var pkg = {
        id: C.newId('pkg'),
        storeId: store.id,
        name: name,
        rangeStart: start,
        rangeEnd: end,
        target: target,
        unitPrice: price,
        currency: currency,
        status: 'active',
        startedAt: startedIso,
        archivedAt: null,
        manual: false,
        entries: [],
        notes: []
      };
      state.packages.push(pkg);
      store.nextProductNumber = Math.max(Number(store.nextProductNumber) || 1, end + 1);

      var archivedCount = 0;
      var now = nowIso();
      state.packages.forEach(function (p) {
        if (p.storeId !== store.id || p.id === pkg.id || p.status !== 'active') return;
        if (C.derivePackage(p).isComplete) {
          p.status = 'archived';
          p.archivedAt = now;
          p.completedAt = p.completedAt || now;
          archivedCount += 1;
        }
      });
      document.getElementById('pkg-dialog').close();
      renderTopbar();
      renderMain();
      updateShare();
      queueSave();
      toast(archivedCount ? 'Yeni paket başladı; tamamlanan ' + archivedCount + ' paket arşive taşındı.' : 'Yeni paket başladı.');
      if (C.derivePackage(pkg).isComplete) celebrationId = pkg.id;
    } else {
      var existing = C.packageById(state, pkgId);
      if (!existing) { showFormError('pkg-error', 'Paket bulunamadı.'); return; }
      var wasComplete = C.derivePackage(existing).isComplete;
      existing.name = name;
      existing.rangeStart = start;
      existing.rangeEnd = Math.max(end, start);
      existing.target = target;
      existing.unitPrice = price;
      existing.startedAt = startedIso;
      if (store && existing.rangeEnd + 1 > (Number(store.nextProductNumber) || 1)) {
        store.nextProductNumber = existing.rangeEnd + 1;
      }
      document.getElementById('pkg-dialog').close();
      renderMain();
      updateShare();
      queueSave();
      toast('Paket güncellendi.');
      if (existing.status === 'active' && !wasComplete && C.derivePackage(existing).isComplete) celebrationId = existing.id;
    }

    if (celebrationId) window.setTimeout(function () { openCelebrate(celebrationId); }, 120);
  }

  function syncPkgFormNew() {
    if (document.getElementById('pkg-mode').value !== 'new') return;
    var nameEl = document.getElementById('pkg-name');
    var startEl = document.getElementById('pkg-start');
    var endEl = document.getElementById('pkg-end');
    var targetEl = document.getElementById('pkg-target');
    var start = Math.round(Number(startEl.value));
    var end = Math.round(Number(endEl.value));
    var target = Math.round(Number(targetEl.value));
    if (document.activeElement === endEl) {
      if (isFinite(start) && start >= 1 && isFinite(end) && end >= start) targetEl.value = end - start + 1;
    } else if (isFinite(start) && start >= 1 && isFinite(target) && target >= 1) {
      endEl.value = start + target - 1;
    }
    start = Math.round(Number(startEl.value));
    target = Math.round(Number(targetEl.value));
    if (!pkgNameTouched && isFinite(start) && start >= 1 && isFinite(target) && target >= 1) {
      nameEl.value = C.estimateRangeName(start, target);
    }
  }

  /* ---------- arşiv dialogu ---------- */

  function updateArchiveTotal() {
    var uploaded = Math.max(0, Number(document.getElementById('archive-uploaded').value) || 0);
    var price = Math.max(0, Number(document.getElementById('archive-price').value) || 0);
    document.getElementById('archive-total').textContent = C.formatMoney(uploaded * price, archiveState.currency || '₺');
  }

  function openArchiveDialog(mode, pkgId) {
    var form = document.getElementById('archive-form');
    var store = currentStore();
    if (!store) { toast('Önce Ayarlar’dan bir mağaza ekle.', 'error'); openSettings(); return; }
    form.reset();
    showFormError('archive-error', '');
    var title = document.getElementById('archive-dialog-title');
    var hint = document.getElementById('archive-dialog-hint');
    var submit = document.getElementById('archive-submit');
    var nameEl = document.getElementById('archive-name');
    var uploadedEl = document.getElementById('archive-uploaded');
    var targetEl = document.getElementById('archive-target');
    var priceEl = document.getElementById('archive-price');
    var dateEl = document.getElementById('archive-date');
    var currency = (state.settings && state.settings.currency) || '₺';
    document.getElementById('archive-mode').value = mode;
    document.getElementById('archive-pkg-id').value = pkgId || '';
    archiveState.currency = currency;

    if (mode === 'edit') {
      var pkg = C.packageById(state, pkgId);
      if (!pkg) return;
      var d = C.derivePackage(pkg);
      currency = currencyOf(pkg, state.settings);
      archiveState.currency = currency;
      title.textContent = 'Arşiv kaydını düzenle';
      submit.textContent = 'Değişiklikleri kaydet';
      nameEl.value = pkg.name;
      uploadedEl.value = d.uploaded;
      targetEl.value = pkg.target;
      priceEl.value = pkg.unitPrice;
      dateEl.value = dateInputFromIso(pkg.archivedAt || pkg.completedAt || pkg.startedAt);
      var uploadedField = uploadedEl.closest('.field');
      if (pkg.manual) {
        uploadedEl.disabled = false;
        uploadedField.hidden = false;
        hint.textContent = 'Bu manuel arşiv kaydını düzenliyorsun. Yüklenen ürün sayısını, hedefi, fiyatı ve bitiş tarihini değiştirebilirsin.';
        uploadedEl.required = true;
      } else {
        uploadedEl.disabled = true;
        uploadedField.hidden = true;
        hint.textContent = 'Bu paket canlı kayıttan geldi; yüklenen ürün sayısı geçmişten gelir. Ad, hedef, fiyat ve bitiş tarihini düzenleyebilirsin.';
        uploadedEl.required = false;
      }
    } else {
      var start = C.nextRangeStart(state, store.id);
      archiveState.rangeStart = start;
      archiveState.nameTouched = false;
      title.textContent = 'Manuel arşiv kaydı';
      submit.textContent = 'Arşive ekle';
      hint.textContent = 'Sistemden önce biten bir paketi buraya ekle. Kayıt, “Biten paketler” listesinde fiş gibi görünür.';
      targetEl.value = 100;
      uploadedEl.value = 100;
      uploadedEl.disabled = false;
      uploadedEl.required = true;
      uploadedEl.closest('.field').hidden = false;
      nameEl.value = C.estimateRangeName(start, 100);
      priceEl.value = (state.settings && state.settings.defaultUnitPrice != null) ? state.settings.defaultUnitPrice : 20;
      dateEl.value = todayKey();
    }
    document.getElementById('archive-currency').textContent = currency;
    updateArchiveTotal();
    document.getElementById('archive-dialog').showModal();
    nameEl.focus();
  }

  function submitArchiveForm() {
    var mode = document.getElementById('archive-mode').value;
    var pkgId = document.getElementById('archive-pkg-id').value;
    var store = currentStore();
    var nameEl = document.getElementById('archive-name');
    var uploadedEl = document.getElementById('archive-uploaded');
    var targetEl = document.getElementById('archive-target');
    var priceEl = document.getElementById('archive-price');
    var dateEl = document.getElementById('archive-date');

    var name = nameEl.value.trim();
    var target = Math.round(Number(targetEl.value));
    var price = Number(priceEl.value);
    var iso = isoFromDateInput(dateEl.value, 12);

    if (!store) { showFormError('archive-error', 'Önce bir mağaza ekle.'); return; }
    if (!name) { showFormError('archive-error', 'Pakete bir ad ver.'); nameEl.focus(); return; }
    if (!isFinite(target) || target < 1) { showFormError('archive-error', 'Paketteki ürün sayısı en az 1 olmalı.'); targetEl.focus(); return; }
    if (!isFinite(price) || price < 0) { showFormError('archive-error', 'Ürün başı fiyat 0 veya daha büyük olmalı.'); priceEl.focus(); return; }
    if (!iso) { showFormError('archive-error', 'Geçerli bir bitiş tarihi seç.'); dateEl.focus(); return; }

    if (mode === 'new') {
      var uploaded = Math.round(Number(uploadedEl.value));
      if (!isFinite(uploaded) || uploaded < 0) { showFormError('archive-error', 'Yüklenen ürün 0 veya daha büyük olmalı.'); uploadedEl.focus(); return; }
      var start = archiveState.rangeStart || C.nextRangeStart(state, store.id);
      var pkg = {
        id: C.newId('pkg'),
        storeId: store.id,
        name: name,
        rangeStart: start,
        rangeEnd: Math.max(start, start + target - 1),
        target: target,
        unitPrice: price,
        currency: archiveState.currency || (state.settings && state.settings.currency) || '₺',
        status: 'archived',
        startedAt: iso,
        archivedAt: iso,
        completedAt: iso,
        manual: true,
        entries: [{ id: C.newId('e'), count: uploaded, at: iso, kind: 'manual' }],
        notes: []
      };
      state.packages.push(pkg);
      store.nextProductNumber = Math.max(Number(store.nextProductNumber) || 1, pkg.rangeEnd + 1);
      document.getElementById('archive-dialog').close();
      renderMain();
      updateShare();
      queueSave();
      toast('Arşive eklendi.');
    } else {
      var existing = C.packageById(state, pkgId);
      if (!existing) { showFormError('archive-error', 'Kayıt bulunamadı.'); return; }
      existing.name = name;
      existing.target = target;
      existing.unitPrice = price;
      existing.archivedAt = iso;
      existing.completedAt = iso;
      if (existing.manual) {
        var up = Math.round(Number(uploadedEl.value));
        if (!isFinite(up) || up < 0) { showFormError('archive-error', 'Yüklenen ürün 0 veya daha büyük olmalı.'); uploadedEl.focus(); return; }
        existing.entries = [{ id: C.newId('e'), count: up, at: iso, kind: 'manual' }];
        existing.startedAt = iso;
      }
      document.getElementById('archive-dialog').close();
      renderMain();
      updateShare();
      queueSave();
      toast('Arşiv kaydı güncellendi.');
    }
  }

  function deleteArchive(pkgId) {
    var pkg = C.packageById(state, pkgId);
    if (!pkg) return;
    if (!window.confirm('“' + pkg.name + '” arşiv kaydı silinsin mi? Bu işlem geri alınamaz.')) return;
    state.packages = state.packages.filter(function (p) { return p.id !== pkgId; });
    renderMain();
    queueSave();
    toast('Arşiv kaydı silindi.');
  }

  /* ---------- ayarlar ---------- */

  function openSettings() {
    var settings = state.settings || {};
    document.getElementById('set-title').value = settings.siteTitle || 'Etsy Tracker';
    document.getElementById('set-price').value = settings.defaultUnitPrice != null ? settings.defaultUnitPrice : 20;
    document.getElementById('set-currency').value = settings.currency || '₺';
    document.getElementById('set-productdir').value = config.productDir || '';
    document.getElementById('set-pin').value = '';
    renderSettingsPin();
    renderSettingsStores();
    document.getElementById('settings-dialog').showModal();
    var first = document.getElementById('set-title');
    if (first) first.focus();
  }

  function renderSettingsStores() {
    var list = document.getElementById('settings-stores');
    if (!list) return;
    if (!state.stores.length) {
      list.innerHTML = '<li class="field-hint">Henüz mağaza yok. Aşağıdan ilk mağazanı ekle.</li>';
      return;
    }
    list.innerHTML = state.stores.map(function (s) {
      var count = C.packagesForStore(state, s.id).length;
      return '<li class="store-edit-row">' +
        '<label class="visually-hidden" for="store-name-' + sid(s.id) + '">Mağaza adı</label>' +
        '<input class="input" id="store-name-' + sid(s.id) + '" type="text" maxlength="60" value="' + esc(s.name) + '" data-store-input="' + esc(s.id) + '" autocomplete="off">' +
        '<button class="btn btn--secondary btn--sm" type="button" data-action="rename-store" data-store-id="' + esc(s.id) + '">Adı kaydet</button>' +
        '<button class="btn btn--ghost btn--sm" type="button" data-action="delete-store" data-store-id="' + esc(s.id) + '">Sil' + (count ? ' (' + count + ' paket)' : '') + '</button>' +
        '</li>';
    }).join('');
  }

  function submitSettingsGeneral() {
    var title = document.getElementById('set-title').value.trim() || 'Etsy Tracker';
    var price = Number(document.getElementById('set-price').value);
    var currency = document.getElementById('set-currency').value.trim() || '₺';
    var productDir = document.getElementById('set-productdir').value.trim();
    if (!isFinite(price) || price < 0) { toast('Varsayılan fiyat 0 veya daha büyük olmalı.', 'error'); return; }
    if (currency.length > 4) { toast('Para birimi simgesi en fazla 4 karakter olabilir.', 'error'); return; }

    var chain = Promise.resolve();
    if (productDir !== (config.productDir || '')) {
      chain = api('/api/config', { method: 'PUT', body: JSON.stringify({ productDir: productDir }) }).then(function (data) {
        config = data.config;
        refreshImagesSoon();
      });
    }
    chain.then(function () {
      state.settings.siteTitle = title;
      state.settings.defaultUnitPrice = price;
      state.settings.currency = currency;
      document.getElementById('settings-dialog').close();
      renderTopbar();
      renderMain();
      updateShare();
      queueSave();
      toast('Ayarlar kaydedildi.');
    }).catch(function (err) {
      toast(err && err.message ? err.message : 'Ayarlar kaydedilemedi.', 'error');
    });
  }

  function hasPin() {
    return !!(state.settings && state.settings.pin && state.settings.pin.hash);
  }

  function renderSettingsPin() {
    var status = document.getElementById('pin-status');
    var removeBtn = document.getElementById('pin-remove');
    if (status) {
      status.textContent = hasPin()
        ? 'PIN açık: arkadaş sayfası PIN girilmeden görünmüyor.'
        : 'Arkadaş sayfası şu an PIN istemiyor.';
    }
    if (removeBtn) removeBtn.hidden = !hasPin();
  }

  function submitPinForm() {
    var input = document.getElementById('set-pin');
    var pin = input.value.trim();
    if (!/^\d{4,8}$/.test(pin)) {
      toast('PIN 4–8 haneli bir sayı olmalı.', 'error');
      input.focus();
      return;
    }
    C.hashPin(pin).then(function (info) {
      return api('/api/config', { method: 'PUT', body: JSON.stringify({ pagePin: pin }) }).then(function (data) {
        config = data.config;
        state.settings.pin = info;
        input.value = '';
        renderSettingsPin();
        queueSave();
        updateShare();
        toast('PIN kaydedildi; arkadaş sayfası PIN soracak, mesaja da ekleniyor.');
      });
    }).catch(function (err) {
      toast(err && err.message ? err.message : 'PIN kaydedilemedi.', 'error');
    });
  }

  function removePin() {
    api('/api/config', { method: 'PUT', body: JSON.stringify({ pagePin: '' }) }).then(function (data) {
      config = data.config;
      state.settings.pin = null;
      renderSettingsPin();
      queueSave();
      updateShare();
      toast('PIN kaldırıldı; arkadaş sayfası yeniden açık.');
    }).catch(function (err) {
      toast(err && err.message ? err.message : 'PIN kaldırılamadı.', 'error');
    });
  }

  function renameStore(storeId) {
    var input = document.querySelector('[data-store-input="' + (window.CSS && CSS.escape ? CSS.escape(storeId) : storeId) + '"]');
    var store = C.storeById(state, storeId);
    if (!input || !store) return;
    var name = input.value.trim();
    if (!name) { toast('Mağaza adı boş olamaz.', 'error'); input.focus(); return; }
    store.name = name;
    renderTopbar();
    renderMain();
    updateShare();
    queueSave();
    renderSettingsStores();
    toast('Mağaza adı güncellendi.');
  }

  function deleteStore(storeId) {
    var store = C.storeById(state, storeId);
    if (!store) return;
    var count = C.packagesForStore(state, storeId).length;
    var msg = '“' + store.name + '” mağazası' + (count ? ' ve içindeki ' + count + ' paket' : '') + ' silinsin mi? Bu işlem geri alınamaz.';
    if (!window.confirm(msg)) return;
    state.stores = state.stores.filter(function (s) { return s.id !== storeId; });
    state.packages = state.packages.filter(function (p) { return p.storeId !== storeId; });
    if (selectedStoreId === storeId) selectStore(state.stores.length ? state.stores[0].id : null);
    renderTopbar();
    renderMain();
    renderSettingsStores();
    updateShare();
    queueSave();
    toast('Mağaza silindi.');
  }

  function submitStoreAdd() {
    var input = document.getElementById('new-store-name');
    var name = input.value.trim();
    if (!name) { toast('Yeni mağazaya bir ad yaz.', 'error'); input.focus(); return; }
    var dup = state.stores.some(function (s) { return s.name.toLocaleLowerCase('tr-TR') === name.toLocaleLowerCase('tr-TR'); });
    if (dup) { toast('Bu adla bir mağaza zaten var.', 'error'); input.select(); return; }
    var store = { id: C.newId('store'), name: name };
    state.stores.push(store);
    selectStore(store.id);
    input.value = '';
    renderTopbar();
    renderMain();
    renderSettingsStores();
    updateShare();
    queueSave();
    toast('Mağaza eklendi: ' + name);
    input.focus();
  }

  /* ---------- kutlama ---------- */

  function openCelebrate(pkgId) {
    var pkg = C.packageById(state, pkgId);
    if (!pkg) return;
    var store = C.storeById(state, pkg.storeId);
    var d = C.derivePackage(pkg);
    var currency = currencyOf(pkg, state.settings);
    celebratePkgId = pkgId;
    document.getElementById('celebrate-title').textContent = pkg.name;
    document.getElementById('celebrate-text').textContent = (store ? store.name + ' mağazasında ' : '') + C.formatNumber(d.target) + ' ürünün tamamı yüklendi. Eline sağlık; arkadaşına haber vermek ister misin?';
    document.getElementById('celebrate-stats').innerHTML =
      '<div><dt>Yüklenen</dt><dd>' + esc(C.formatNumber(d.uploaded)) + ' / ' + esc(C.formatNumber(d.target)) + '</dd></div>' +
      '<div><dt>Kazanç</dt><dd>' + esc(C.formatMoney(d.earned, currency)) + '</dd></div>' +
      '<div><dt>Paket değeri</dt><dd>' + esc(C.formatMoney(d.packageValue, currency)) + '</dd></div>';
    var digits = C.whatsappDigits(config.whatsappNumber);
    var shareBtn = document.getElementById('celebrate-share');
    shareBtn.disabled = !digits;
    document.getElementById('celebrate-hint').textContent = digits
      ? 'WhatsApp, mesajı hazır şekilde açar; göndermeden önce göz atabilirsin.'
      : 'WhatsApp’tan bildirmek için önce Paylaş kartından numaranı kaydet.';
    var dlg = document.getElementById('celebrate-dialog');
    if (!dlg.open) dlg.showModal();
  }

  /* ---------- eylemler ---------- */

  function handleAction(action, el) {
    if (!state) return;
    var pkgId = el.getAttribute('data-pkg-id');
    if (action === 'select-store') {
      selectStore(el.getAttribute('data-store-id'));
      renderTopbar();
      renderMain();
      updateShare();
    } else if (action === 'toggle-theme') {
      toggleTheme();
    } else if (action === 'open-settings') {
      openSettings();
    } else if (action === 'remove-pin') {
      removePin();
    } else if (action === 'focus-publish') {
      if (publishCard.scrollIntoView) publishCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
      var retry = publishCard.querySelector('[data-action="retry-publish"]');
      if (retry && !retry.disabled) retry.focus();
    } else if (action === 'new-package') {
      openPkgDialog('new');
    } else if (action === 'edit-package') {
      openPkgDialog('edit', pkgId);
    } else if (action === 'quick-add') {
      var pkg = C.packageById(state, pkgId);
      if (!pkg || pkg.status !== 'active') return;
      var requested = Math.max(1, Math.round(Number(el.getAttribute('data-count')) || 1));
      var beforeDerived = C.derivePackage(pkg);
      if (beforeDerived.isComplete) { toast('Bu paket zaten tamamlandı; yeni paket başlatabilirsin.'); return; }
      var count = Math.min(requested, beforeDerived.remaining);
      var wasComplete = beforeDerived.isComplete;
      pkg.entries = Array.isArray(pkg.entries) ? pkg.entries : [];
      pkg.entries.push({ id: C.newId('e'), count: count, at: nowIso(), kind: 'upload' });
      var nowComplete = C.derivePackage(pkg).isComplete;
      renderMain();
      updateShare();
      queueSave();
      if (count < requested) toast('Hedefe kalan ' + count + ' ürün eklendi; paket tamamlandı.');
      if (!wasComplete && nowComplete) openCelebrate(pkg.id);
    } else if (action === 'undo') {
      var upkg = C.packageById(state, pkgId);
      if (!upkg || upkg.status !== 'active') return;
      var last = lastAction(upkg);
      if (!last) { toast('Geri alınacak bir işlem yok.'); return; }
      if (last.type === 'entry') {
        upkg.entries = upkg.entries.filter(function (e) { return e.id !== last.item.id; });
      } else {
        upkg.notes = upkg.notes.filter(function (n) { return n.id !== last.item.id; });
      }
      renderMain();
      updateShare();
      queueSave();
      toast('Geri alındı: ' + describeAction(last));
    } else if (action === 'delete-note') {
      var npkg = C.packageById(state, pkgId);
      var noteId = el.getAttribute('data-note-id');
      if (!npkg || !noteId) return;
      npkg.notes = (npkg.notes || []).filter(function (n) { return n.id !== noteId; });
      renderMain();
      updateShare();
      queueSave();
      toast('Not silindi.');
    } else if (action === 'new-archive') {
      openArchiveDialog('new');
    } else if (action === 'edit-archive') {
      openArchiveDialog('edit', pkgId);
    } else if (action === 'delete-archive') {
      deleteArchive(pkgId);
    } else if (action === 'share-package') {
      var spkg = C.packageById(state, pkgId);
      openWhatsAppFor(spkg);
    } else if (action === 'retry-publish') {
      el.disabled = true;
      api('/api/publish', { method: 'POST' }).then(function (data) {
        pubInfo = data;
        renderPublish(true);
      }).catch(function (err) {
        toast('Yayın başlatılamadı: ' + (err && err.message ? err.message : ''), 'error');
      });
    } else if (action === 'copy-link') {
      var url = config.siteUrl || '';
      if (!url) { toast('Site adresi tanımlı değil.', 'error'); return; }
      copyText(url).then(function (ok) {
        toast(ok ? 'Bağlantı kopyalandı.' : 'Bağlantı panoya kopyalanamadı; adresi elle seçebilirsin.', ok ? '' : 'error');
      });
    } else if (action === 'sync-images') {
      el.disabled = true;
      api('/api/images/sync', { method: 'POST' }).then(function (data) {
        if (data.status) { imagesInfo = data.status; renderImages(true); }
        toast('Klasör taranıyor; yeni görseller bulunursa kendiliğinden yayınlanır.');
        startImagesPolling();
      }).catch(function (err) {
        toast('Tarama başlatılamadı: ' + (err && err.message ? err.message : ''), 'error');
      });
    } else if (action === 'rename-store') {
      renameStore(el.getAttribute('data-store-id'));
    } else if (action === 'delete-store') {
      deleteStore(el.getAttribute('data-store-id'));
    }
  }

  /* ---------- form olayları ---------- */

  function submitCorrection(form) {
    var pkg = C.packageById(state, form.getAttribute('data-pkg-id'));
    if (!pkg || pkg.status !== 'active') return;
    var input = form.querySelector('input[type="number"]');
    var raw = input.value.trim();
    var value = Number(raw);
    if (raw === '' || !isFinite(value) || value < 0) {
      toast('Bugünkü toplam 0 veya daha büyük bir sayı olmalı.', 'error');
      input.focus();
      return;
    }
    var beforeDerived = C.derivePackage(pkg);
    var maxToday = beforeDerived.todayCount + beforeDerived.remaining;
    if (Math.round(value) > maxToday) {
      toast('Bugünkü toplam en fazla ' + C.formatNumber(maxToday) + ' olabilir; hedefe kalan ürün ' + C.formatNumber(beforeDerived.remaining) + '.', 'error');
      input.value = String(beforeDerived.todayCount);
      input.focus();
      input.select();
      return;
    }
    var delta = C.deltaForTodayTotal(pkg, value);
    if (delta === null) { toast('Geçerli bir sayı yaz.', 'error'); return; }
    if (delta === 0) { toast('Bugünkü toplam zaten ' + C.formatNumber(Math.round(value)) + '.'); return; }
    var wasComplete = beforeDerived.isComplete;
    pkg.entries = Array.isArray(pkg.entries) ? pkg.entries : [];
    pkg.entries.push({ id: C.newId('e'), count: delta, at: nowIso(), kind: 'correction' });
    var nowComplete = C.derivePackage(pkg).isComplete;
    renderMain();
    updateShare();
    queueSave();
    toast('Bugünün toplamı ' + C.formatNumber(Math.round(value)) + ' olarak ayarlandı.');
    if (!wasComplete && nowComplete) openCelebrate(pkg.id);
  }

  function submitNote(form) {
    var pkg = C.packageById(state, form.getAttribute('data-pkg-id'));
    if (!pkg || pkg.status !== 'active') return;
    var input = form.querySelector('input[type="text"]');
    var text = input.value.replace(/\s+/g, ' ').trim();
    if (!text) { toast('Not boş olamaz; kısa bir cümle yaz.', 'error'); input.focus(); return; }
    pkg.notes = Array.isArray(pkg.notes) ? pkg.notes : [];
    pkg.notes.push({ id: C.newId('n'), date: todayKey(), text: text.slice(0, 280), at: nowIso() });
    renderMain();
    updateShare();
    queueSave();
    toast('Not eklendi.');
  }

  document.addEventListener('submit', function (event) {
    var form = event.target;
    if (!form || !form.getAttribute) return;
    var kind = form.getAttribute('data-form');
    if (!kind) {
      if (form.id === 'share-number-form') {
        event.preventDefault();
        var digits = C.whatsappDigits(shareNumberInput.value);
        if (shareNumberInput.value.trim() && digits.length < 10) {
          toast('Numara kısa görünüyor; ülke koduyla yaz (ör. 90 5xx xxx xx xx).', 'error');
          shareNumberInput.focus();
          return;
        }
        api('/api/config', { method: 'PUT', body: JSON.stringify({ whatsappNumber: digits }) }).then(function (data) {
          config = data.config;
          shareNumberInput.value = config.whatsappNumber || '';
          updateShare();
          toast(config.whatsappNumber ? 'Numara kaydedildi.' : 'Numara kaldırıldı.');
        }).catch(function (err) {
          toast(err && err.message ? err.message : 'Numara kaydedilemedi.', 'error');
        });
      } else if (form.id === 'settings-store-add') {
        event.preventDefault();
        submitStoreAdd();
      }
      return;
    }
    event.preventDefault();
    if (kind === 'package') submitPkgForm();
    else if (kind === 'archive') submitArchiveForm();
    else if (kind === 'correction') submitCorrection(form);
    else if (kind === 'note') submitNote(form);
    else if (kind === 'settings-general') submitSettingsGeneral();
    else if (kind === 'settings-pin') submitPinForm();
    else if (kind === 'store-add') submitStoreAdd();
  });

  document.addEventListener('click', function (event) {
    var closeBtn = event.target.closest ? event.target.closest('[data-close]') : null;
    if (closeBtn) {
      var dlg = closeBtn.closest('dialog');
      if (dlg) dlg.close();
      return;
    }
    var el = event.target.closest ? event.target.closest('[data-action]') : null;
    if (!el) return;
    handleAction(el.getAttribute('data-action'), el);
  });

  document.addEventListener('input', function (event) {
    var target = event.target;
    if (!target || !target.id) return;
    if (target.id === 'pkg-name') { pkgNameTouched = target.value.trim().length > 0; resetPkgFormErrors(); }
    else if (target.id === 'pkg-start' || target.id === 'pkg-end' || target.id === 'pkg-target') { syncPkgFormNew(); resetPkgFormErrors(); }
    else if (target.id === 'pkg-price' || target.id === 'pkg-started') resetPkgFormErrors();
    else if (target.id === 'archive-uploaded' || target.id === 'archive-target' || target.id === 'archive-price') {
      if (target.id === 'archive-target' && document.getElementById('archive-mode').value === 'new' && !archiveState.nameTouched) {
        var start = archiveState.rangeStart || 1;
        var t = Math.round(Number(target.value));
        if (isFinite(t) && t >= 1) document.getElementById('archive-name').value = C.estimateRangeName(start, t);
      }
      updateArchiveTotal();
      showFormError('archive-error', '');
    } else if (target.id === 'archive-name') {
      archiveState.nameTouched = target.value.trim().length > 0;
      showFormError('archive-error', '');
    } else if (target.id === 'archive-date' || target.id === 'archive-price') {
      showFormError('archive-error', '');
    }
  });

  $all('dialog').forEach(function (dlg) {
    dlg.addEventListener('click', function (event) {
      if (event.target === dlg) dlg.close();
    });
    dlg.addEventListener('close', function () {
      archiveState.nameTouched = false;
    });
  });

  document.getElementById('share-send').addEventListener('click', function () {
    var id = shareSendBtn.getAttribute('data-pkg-id');
    if (!id) return;
    openWhatsAppFor(C.packageById(state, id));
  });

  document.getElementById('share-copy-text').addEventListener('click', function () {
    var text = shareMessageBox.value;
    copyText(text).then(function (ok) {
      if (ok) { toast('Mesaj kopyalandı.'); return; }
      shareMessageBox.focus();
      shareMessageBox.select();
      try { document.execCommand('copy'); toast('Mesaj kopyalandı.'); }
      catch (e) { toast('Mesaj kopyalanamadı; kutu içinden elle seçebilirsin.', 'error'); }
    });
  });

  document.getElementById('celebrate-share').addEventListener('click', function () {
    if (!celebratePkgId) return;
    openWhatsAppFor(C.packageById(state, celebratePkgId));
  });

  document.getElementById('celebrate-new').addEventListener('click', function () {
    document.getElementById('celebrate-dialog').close();
    openPkgDialog('new');
  });

  document.getElementById('boot-retry').addEventListener('click', function () {
    window.location.reload();
  });

  /* ---------- yoklama (polling) ---------- */

  function pollPublish() {
    if (!state) return;
    api('/api/publish').then(function (data) {
      var changed = JSON.stringify(data) !== JSON.stringify(pubInfo);
      pubInfo = data;
      if (changed) renderPublish();
    }).catch(function () { /* yardımcı kapanmış olabilir; sonraki turda yeniden denenir */ });
  }

  function refreshImagesSoon() {
    return api('/api/images').then(function (data) {
      if (!imagesInfo || JSON.stringify(data) !== JSON.stringify(imagesInfo)) {
        imagesInfo = data;
        renderImages();
      }
      startImagesPolling();
    }).catch(function () { /* yok */ });
  }

  var imagesTimer = null;
  function startImagesPolling() {
    if (imagesTimer) { window.clearInterval(imagesTimer); imagesTimer = null; }
    if (imagesInfo && imagesInfo.running) {
      imagesTimer = window.setInterval(function () {
        api('/api/images').then(function (data) {
          imagesInfo = data;
          renderImages();
          if (!data.running) startImagesPolling();
        }).catch(function () { /* yok */ });
      }, 1100);
    }
  }

  function beat() {
    api('/api/heartbeat', { method: 'POST' }).catch(function () { /* yok */ });
  }

  function startTimers() {
    if (timersStarted) return;
    timersStarted = true;
    beat();
    window.setInterval(pollPublish, 1800);
    window.setInterval(beat, 15000);
    window.setInterval(function () {
      syncTick += 1;
      if (imagesInfo && imagesInfo.running) return;
      if (syncTick % 5 === 0) refreshImagesSoon();
    }, 1600);
  }

  /* ---------- açılış ---------- */

  function renderAll() {
    renderTopbar();
    renderMain();
    renderPublish();
    renderImages();
    updateShare();
  }

  function boot() {
    Promise.all([
      api('/api/config'),
      api('/api/state'),
      api('/api/images'),
      api('/api/publish')
    ]).then(function (results) {
      config = results[0];
      state = results[1];
      imagesInfo = results[2];
      pubInfo = results[3];
      try { selectedStoreId = localStorage.getItem(STORE_KEY); } catch (e) { selectedStoreId = null; }
      currentStore();
      shareNumberInput.value = config.whatsappNumber || '';
      document.getElementById('boot-error').hidden = true;
      document.getElementById('panel').hidden = false;
      renderAll();
      startTimers();
      startImagesPolling();
    }).catch(function (err) {
      document.getElementById('boot-error').hidden = false;
      var msg = document.getElementById('boot-error-text');
      if (msg && err && err.message) msg.textContent = 'Yerel yardımcı yanıt vermiyor (' + err.message + '). Masaüstündeki “Etsy Tracker” kısayolunu yeniden açmayı dene.';
    });
  }

  boot();
})();
