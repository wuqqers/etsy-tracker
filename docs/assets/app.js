/* Etsy Tracker arkadaş sayfası. Veri: aynı klasördeki data.json. */
(function () {
  'use strict';

  var C = window.TrackerCore;
  var THEME_KEY = 'etsy-tracker-theme';
  var STORE_KEY = 'etsy-tracker-store';
  var UNLOCK_KEY = 'etsy-tracker-unlock';
  var appEl = document.getElementById('app');
  var state = null;
  var selectedStoreId = null;
  var lastUpdatedAt = null;
  var litIds = [];
  var lightboxIndex = 0;
  var POLL_MS = 60000;

  var ICON_SUN = '<svg class="theme-icon theme-icon--sun" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  var ICON_MOON = '<svg class="theme-icon theme-icon--moon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z"/></svg>';

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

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
    try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* depolama kapalıysa oturumluk kalır */ }
    updateThemeButton();
  }

  function storeName(store) {
    return store && store.name ? store.name : 'Mağaza';
  }

  function pinInfo() {
    var pin = state && state.settings && state.settings.pin;
    return pin && pin.hash ? pin : null;
  }

  function isUnlocked() {
    var pin = pinInfo();
    if (!pin) return true;
    try { return sessionStorage.getItem(UNLOCK_KEY) === pin.hash; } catch (e) { return false; }
  }

  function pinGateHtml(store) {
    return '<main class="page" id="main"><section class="pin-gate" aria-labelledby="pin-title">' +
      '<div class="pin-gate__card" id="pin-gate">' +
      '<span class="pin-gate__mark" aria-hidden="true"><span></span><span></span><span></span><span></span></span>' +
      '<h1 class="pin-gate__title" id="pin-title">Atölye kapısı</h1>' +
      '<p class="pin-gate__text">Bu sayfa PIN ile korunuyor. PIN’i mağaza sahibinden iste.</p>' +
      '<form class="pin-gate__form" id="pin-form" novalidate>' +
      '<label class="visually-hidden" for="pin-input">PIN</label>' +
      '<input class="pin-gate__input" id="pin-input" name="pin" type="password" inputmode="numeric" autocomplete="off" maxlength="8" pattern="[0-9]*" placeholder="• • • •" aria-describedby="pin-error">' +
      '<button class="pin-gate__submit" type="submit">Aç</button>' +
      '</form>' +
      '<p class="pin-gate__error" id="pin-error" role="alert" hidden></p>' +
      '<p class="pin-gate__foot">' + esc(storeName(store)) + ' · Etsy Tracker</p>' +
      '</div></section></main>';
  }

  function setPinError(message) {
    var el = document.getElementById('pin-error');
    if (!el) return;
    el.textContent = message || '';
    el.hidden = !message;
  }

  function currencyOf(pkg, settings) {
    return (pkg && pkg.currency) || (settings && settings.currency) || '₺';
  }

  function iconButton() {
    return '<button class="icon-btn" id="theme-toggle" type="button">' + ICON_SUN + ICON_MOON + '</button>';
  }

  function topbarHtml(settings, store) {
    var title = esc((settings && settings.siteTitle) || 'Etsy Tracker');
    var storeTag = store ? '<span class="topbar__store">' + esc(storeName(store)) + '</span>' : '';
    return '<header class="topbar"><div class="container topbar__inner">' +
      '<div class="brand">' +
      '<span class="brand-mark" aria-hidden="true"><span></span><span></span><span></span><span></span></span>' +
      '<span class="wordmark">' + title + '</span>' +
      '</div>' +
      '<div class="topbar__actions">' + storeTag + iconButton() + '</div>' +
      '</div></header>';
  }

  function storeTabsHtml(stores, selectedId) {
    if (!stores || stores.length < 2) return '';
    var html = '<div class="store-tabs" role="group" aria-label="Mağazalar">';
    stores.forEach(function (s) {
      var active = s.id === selectedId;
      html += '<button class="store-tab" type="button" data-store-id="' + esc(s.id) + '" aria-pressed="' + (active ? 'true' : 'false') + '">' + esc(s.name) + '</button>';
    });
    html += '</div>';
    return html;
  }

  function factsHtml(d, pace, currency) {
    var eta;
    if (d.isComplete) {
      eta = 'Tamamlandı';
    } else if (pace && pace.etaKey) {
      eta = C.formatLongDate(pace.etaKey);
    } else {
      eta = 'Veri bekleniyor';
    }
    return '<dl class="hero__facts">' +
      '<div class="fact"><dt class="fact__label">Kazanç</dt><dd class="fact__value">' + esc(C.formatMoney(d.earned, currency)) + '</dd></div>' +
      '<div class="fact"><dt class="fact__label">Paket değeri</dt><dd class="fact__value">' + esc(C.formatMoney(d.packageValue, currency)) + '</dd></div>' +
      '<div class="fact"><dt class="fact__label">Tahmini bitiş</dt><dd class="fact__value fact__value--date">' + esc(eta) + '</dd></div>' +
      '</dl>';
  }

  function tagHtml(d, pace) {
    var paceText;
    if (d.isComplete) {
      paceText = 'Yeni paket başlayınca bu etiket yeniden asılır.';
    } else if (pace && pace.etaKey) {
      paceText = 'Son haftanın temposuyla günde ' + C.formatNumber(pace.dailyRate) + ' ürün, ' + pace.daysLeft + ' gün kaldı.';
    } else if (pace && pace.windowTotal === 0) {
      paceText = 'Bu hafta yükleme olmayınca tempo hesaplanmıyor.';
    } else {
      paceText = 'Tempo için ilk yüklemeler bekleniyor.';
    }
    return '<div class="hero__visual">' +
      '<aside class="tag' + (d.isComplete ? ' tag--done' : '') + '" aria-label="Paket ilerlemesi">' +
      '<span class="tag__eye" aria-hidden="true"></span>' +
      '<p class="tag__label">paket ilerlemesi</p>' +
      '<p class="tag__fraction" role="img" aria-label="Paketin yüzde ' + d.percent + '\'i tamamlandı">' +
      '<span class="tag__count">' + esc(C.formatNumber(d.uploaded)) + '</span>' +
      '<span class="tag__of">/<span class="tag__target">' + esc(C.formatNumber(d.target)) + '</span></span>' +
      '</p>' +
      '<div class="tag__meta"><span class="tag__caption">ürün yüklendi</span><span class="tag__percent">yüzde ' + d.percent + '</span></div>' +
      '<p class="tag__pace">' + esc(paceText) + '</p>' +
      '</aside>' +
      '</div>';
  }

  function tapeHtml(d) {
    var pct = Math.max(0, Math.min(100, d.percentExact));
    var markerPct = Math.min(97, Math.max(3, pct));
    var align = pct < 8 ? ' tape__marker--start' : (pct > 92 ? ' tape__marker--end' : '');
    var steps = d.target >= 8
      ? [0, Math.round(d.target * 0.25), Math.round(d.target * 0.5), Math.round(d.target * 0.75), d.target]
      : [0, d.target];
    var scale = steps.map(function (n) { return '<span>' + esc(C.formatNumber(n)) + '</span>'; }).join('');
    return '<div class="tape" role="img" aria-label="' + esc(C.formatNumber(d.target) + ' üründen ' + C.formatNumber(d.uploaded) + ' ürün yüklendi') + '">' +
      '<span class="tape__marker' + align + '" style="left: ' + markerPct.toFixed(2) + '%"><span class="tape__marker-label">' + esc(C.formatNumber(d.uploaded)) + '. ürün</span></span>' +
      '<div class="tape__track">' +
      '<span class="tape__fill" style="--fill: ' + (pct / 100).toFixed(4) + '"></span>' +
      '<span class="tape__ticks" aria-hidden="true"></span>' +
      '</div>' +
      '<div class="tape__scale" aria-hidden="true">' + scale + '</div>' +
      '</div>';
  }

  function activeHeroHtml(store, pkg, activeList, stores, settings) {
    var d = C.derivePackage(pkg);
    var pace = C.paceOf(pkg);
    var currency = currencyOf(pkg, settings);
    var lede = d.isComplete
      ? storeName(store) + ' mağazasında ' + pkg.name + ' paketi tamamlandı, ' + C.formatNumber(d.target) + ' ürün yüklendi.'
      : storeName(store) + ' mağazasında ' + C.formatNumber(d.uploaded) + ' ürün yüklendi, ' + C.formatNumber(d.remaining) + ' ürün sırada.';
    var others = activeList.slice(1);
    var moreHtml = '';
    if (others.length) {
      moreHtml = '<div class="hero__more"><p class="hero__more-title">Bu mağazada ayrıca aktif</p><ul class="hero__more-list">' +
        others.map(function (p) {
          var pd = C.derivePackage(p);
          return '<li><span>' + esc(p.name) + '</span><span class="hero__more-count">' + esc(C.formatNumber(pd.uploaded)) + ' / ' + esc(C.formatNumber(pd.target)) + '</span></li>';
        }).join('') + '</ul></div>';
    }
    return '<section class="hero' + (d.isComplete ? ' hero--complete' : '') + '" aria-labelledby="hero-title">' +
      '<div class="container hero__grid">' +
      '<div class="hero__intro">' +
      storeTabsHtml(stores, store.id) +
      '<h1 class="hero__title" id="hero-title">' + esc(d.isComplete ? 'Paket tamamlandı' : pkg.name) + '</h1>' +
      '<p class="hero__lede">' + esc(lede) + '</p>' +
      '<a class="hero__jump" href="#raf">Ürün rafına bak</a>' +
      factsHtml(d, pace, currency) +
      moreHtml +
      '</div>' +
      tagHtml(d, pace) +
      '</div>' +
      '<div class="container hero__tape">' + tapeHtml(d) + '</div>' +
      '</section>';
  }

  function quietHeroHtml(store, stores, settings) {
    var hasStore = !!store;
    var title = hasStore ? 'Bu mağazada aktif paket yok' : 'Henüz paket yok';
    var lede = hasStore
      ? store.name + ' için yeni paket başladığında ürün sayısı ve raf burada belirecek.'
      : 'İlk paket başladığında ürün sayısı ve raf burada belirecek.';
    return '<section class="hero hero--quiet" aria-labelledby="hero-title">' +
      '<div class="container hero__grid hero__grid--single">' +
      '<div class="hero__intro">' +
      storeTabsHtml(stores, store && store.id) +
      '<h1 class="hero__title" id="hero-title">' + esc(title) + '</h1>' +
      '<p class="hero__lede">' + esc(lede) + '</p>' +
      '</div></div></section>';
  }

  function rhythmHtml(pkg) {
    var pace = C.paceOf(pkg);
    var max = pace.days.reduce(function (m, d) { return Math.max(m, d.count); }, 0);
    var total = pace.windowTotal;
    var items = pace.days.map(function (day) {
      var height = day.count > 0 && max > 0 ? Math.max(8, Math.round((day.count / max) * 100)) : 0;
      return '<li class="rhythm__day' + (day.isToday ? ' is-today' : '') + '"' + (day.isToday ? ' aria-current="date"' : '') + '>' +
        '<span class="rhythm__count">' + esc(C.formatNumber(day.count)) + '</span>' +
        '<span class="rhythm__track" aria-hidden="true"><span class="rhythm__bar" style="height: ' + height + '%"></span></span>' +
        '<span class="rhythm__label">' + esc(day.weekday) + '<span class="rhythm__date">' + Number(day.key.slice(8, 10)) + '</span></span>' +
        '</li>';
    }).join('');
    var rate = Math.round(pace.dailyRate * 10) / 10;
    var sum = total > 0
      ? 'Son 7 günde ' + esc(C.formatNumber(total)) + ' ürün yüklendi, günde ortalama ' + esc(C.formatNumber(rate)) + ' ürün.'
      : 'Son 7 günde henüz yüklenen ürün yok.';
    return '<section class="band rhythm" aria-labelledby="rhythm-title"><div class="container">' +
      '<div class="rhythm__panel">' +
      '<div class="section__head"><h2 id="rhythm-title">Son 7 gün</h2><p class="section__note">Bugünün sütunu en sağda.</p></div>' +
      '<div class="rhythm__layout">' +
      '<ol class="rhythm__days">' + items + '</ol>' +
      '<div class="rhythm__side">' +
      '<p class="rhythm__rate"><strong>' + esc(C.formatNumber(rate)) + '</strong><span>ürün / gün</span></p>' +
      '<p class="rhythm__sum">' + sum + '</p>' +
      '</div>' +
      '</div>' +
      '</div>' +
      '</div></section>';
  }

  function notesHtml(pkg) {
    var notes = C.recentNotes(pkg, 3);
    if (!notes.length) return '';
    var items = notes.map(function (n) {
      return '<li class="note"><time class="note__date" datetime="' + esc(n.date) + '">' + esc(C.formatShortDate(n.date)) + '</time>' +
        '<p class="note__text">' + esc(n.text) + '</p></li>';
    }).join('');
    return '<section class="section notes" aria-labelledby="notes-title"><div class="container">' +
      '<div class="section__head"><h2 id="notes-title">Atölyeden notlar</h2><p class="section__note">En son üç not.</p></div>' +
      '<ol class="notes__list">' + items + '</ol>' +
      '</div></section>';
  }

  function shelfHtml(pkg) {
    var start = Number(pkg.rangeStart);
    var end = Number(pkg.rangeEnd);
    if (!isFinite(start) || !isFinite(end) || start <= 0 || end < start || end - start > 299) {
      litIds = [];
      return '';
    }
    var d = C.derivePackage(pkg);
    var count = end - start + 1;
    var litCount = Math.min(count, Math.max(0, d.uploaded));
    var litNumbers = [];
    var items = [];
    for (var i = 0; i < count; i++) {
      var n = start + i;
      var lit = i < litCount;
      if (lit) litNumbers.push(n);
      if (lit) {
        items.push('<li class="shelf__item"><button type="button" class="shelf__tile shelf__tile--lit" data-shelf-open="' + n + '" aria-label="Ürün ' + n + ' görselini büyüt">' +
          '<img src="products/' + n + '.webp" alt="" width="760" height="760" loading="lazy" decoding="async">' +
          '<span class="shelf__no" aria-hidden="true">' + n + '</span>' +
          '<span class="shelf__missing">Görsel bekleniyor</span>' +
          '</button></li>');
      } else {
        items.push('<li class="shelf__item" aria-hidden="true"><div class="shelf__tile shelf__tile--waiting">' +
          '<img src="products/' + n + '.webp" alt="" width="760" height="760" loading="lazy" decoding="async">' +
          '<span class="shelf__no">' + n + '</span>' +
          '<span class="shelf__missing">Görsel yok</span>' +
          '</div></li>');
      }
    }
    litIds = litNumbers;
    return '<section class="section shelf" id="raf" aria-labelledby="shelf-title"><div class="container">' +
      '<div class="section__head"><h2 id="shelf-title">Ürün rafı</h2>' +
      '<p class="shelf__legend"><span class="legend-chip legend-chip--lit">' + esc(C.formatNumber(litCount)) + ' ışıkta</span><span class="legend-chip">' + esc(C.formatNumber(count - litCount)) + ' sırada</span></p></div>' +
      '<ol class="shelf__grid">' + items.join('') + '</ol>' +
      '</div></section>';
  }

  function archiveHtml(store, archived, settings) {
    var body;
    if (!archived.length) {
      body = '<p class="archive__empty">Tamamlanan ilk paket burada bir fiş gibi duracak.</p>';
    } else {
      body = '<ol class="receipts">' + archived.map(function (pkg) {
        var d = C.derivePackage(pkg);
        var currency = currencyOf(pkg, settings);
        var dateValue = pkg.archivedAt || pkg.completedAt || pkg.startedAt;
        return '<li class="receipt">' +
          '<div class="receipt__head"><h3 class="receipt__name">' + esc(pkg.name) + '</h3>' +
          '<time class="receipt__date" datetime="' + esc(pkg.archivedAt || pkg.completedAt || '') + '">' + esc(dateValue ? C.formatLongDate(dateValue) : '') + '</time></div>' +
          '<dl class="receipt__meta">' +
          '<div><dt>Yüklenen</dt><dd>' + esc(C.formatNumber(d.uploaded)) + ' ürün</dd></div>' +
          '<div><dt>Ürün başı</dt><dd>' + esc(C.formatMoney(d.unitPrice, currency)) + '</dd></div>' +
          '</dl>' +
          '<p class="receipt__total">' + esc(C.formatMoney(d.earned, currency)) + '</p>' +
          '</li>';
      }).join('') + '</ol>';
    }
    var title = 'Biten paketler';
    return '<section class="section archive" aria-labelledby="archive-title"><div class="container">' +
      '<div class="section__head"><h2 id="archive-title">' + title + '</h2>' +
      (archived.length ? '<p class="section__note">' + esc(storeName(store)) + ' mağazasında tamamlananlar.</p>' : '') +
      '</div>' + body + '</div></section>';
  }

  function lightboxHtml() {
    if (!litIds.length) return '';
    return '<dialog class="lightbox" id="lightbox" aria-label="Ürün görseli">' +
      '<div class="lightbox__bar"><p class="lightbox__caption" id="lightbox-caption">Ürün ' + litIds[0] + '</p>' +
      '<button class="text-btn" type="button" data-lightbox-close>Kapat</button></div>' +
      '<img class="lightbox__img" id="lightbox-img" src="products/' + litIds[0] + '.webp" alt="Ürün ' + litIds[0] + '" width="900" height="900">' +
      '<div class="lightbox__nav">' +
      '<button class="text-btn" type="button" data-lightbox-prev>Önceki</button>' +
      '<button class="text-btn" type="button" data-lightbox-next>Sonraki</button>' +
      '</div></dialog>';
  }

  function footerHtml(settings) {
    var updated = state && state.updatedAt ? 'Son güncelleme: ' + esc(C.formatDateTime(state.updatedAt)) : '';
    var title = esc((settings && settings.siteTitle) || 'Etsy Tracker');
    return '<footer class="footer"><div class="container footer__inner">' +
      '<p>' + updated + '</p><p class="footer__brand">' + title + '</p>' +
      '</div></footer>';
  }

  function render() {
    if (!state) return;
    var settings = state.settings || {};
    var stores = Array.isArray(state.stores) ? state.stores : [];
    var selected = stores.filter(function (s) { return s.id === selectedStoreId; })[0] || stores[0] || null;
    if (selected) selectedStoreId = selected.id;
    if (!isUnlocked()) {
      if (!document.getElementById('pin-gate')) {
        appEl.innerHTML = topbarHtml(settings, selected) + pinGateHtml(selected);
        document.body.classList.add('is-ready');
        updateThemeButton();
        var pinInput = document.getElementById('pin-input');
        if (pinInput) pinInput.focus();
      }
      return;
    }
    var active = selected ? C.activePackages(state, selected.id) : [];
    var archived = selected ? C.archivedPackages(state, selected.id) : [];
    var primary = active[0] || null;

    var main = '';
    if (primary) {
      main += activeHeroHtml(selected, primary, active, stores, settings);
      main += shelfHtml(primary);
      main += rhythmHtml(primary);
      main += notesHtml(primary);
    } else {
      litIds = [];
      main += quietHeroHtml(selected, stores, settings);
    }
    main += archiveHtml(selected, archived, settings);

    appEl.innerHTML = topbarHtml(settings, selected) + '<main class="page" id="main">' + main + '</main>' + footerHtml(settings) + lightboxHtml();
    document.body.classList.add('is-ready');
    updateThemeButton();
  }

  function renderLoading() {
    appEl.innerHTML = '<div class="app-message" role="status"><p class="app-message__title">Etsy Tracker</p><p class="app-message__text">İlerleme yükleniyor…</p></div>';
  }

  function renderError(message) {
    appEl.innerHTML = '<div class="app-message" role="alert"><p class="app-message__title">İlerleme şu an okunamadı</p>' +
      '<p class="app-message__text">' + esc(message || 'Bağlantıyı kontrol edip yeniden dene.') + '</p>' +
      '<button class="text-btn" type="button" data-retry>Tekrar dene</button></div>';
  }

  function applyStorePreference() {
    try {
      var stored = localStorage.getItem(STORE_KEY);
      if (stored) selectedStoreId = stored;
    } catch (e) { /* yok */ }
  }

  function loadState(silent) {
    if (!silent) renderLoading();
    fetch('data.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (res) {
        if (!res.ok) throw new Error('Veri dosyası bulunamadı.');
        return res.json();
      })
      .then(function (data) {
        if (!data || !Array.isArray(data.packages)) throw new Error('Veri biçimi beklenmedik.');
        state = data;
        var changed = data.updatedAt !== lastUpdatedAt;
        lastUpdatedAt = data.updatedAt;
        if (!silent || changed) render();
      })
      .catch(function (err) {
        if (!state) renderError(err && err.message ? err.message : '');
      });
  }

  function lightboxUpdate() {
    var dialog = document.getElementById('lightbox');
    if (!dialog) return;
    var id = litIds[lightboxIndex];
    var img = document.getElementById('lightbox-img');
    var caption = document.getElementById('lightbox-caption');
    if (!id || !img || !caption) return;
    img.src = 'products/' + id + '.webp';
    img.alt = 'Ürün ' + id;
    caption.textContent = 'Ürün ' + id + ' (' + (lightboxIndex + 1) + ' / ' + litIds.length + ')';
    var prev = dialog.querySelector('[data-lightbox-prev]');
    var next = dialog.querySelector('[data-lightbox-next]');
    var many = litIds.length > 1;
    if (prev) prev.disabled = !many;
    if (next) next.disabled = !many;
  }

  function openLightbox(productNumber) {
    var dialog = document.getElementById('lightbox');
    if (!dialog) return;
    var idx = litIds.indexOf(productNumber);
    if (idx < 0) return;
    lightboxIndex = idx;
    lightboxUpdate();
    if (!dialog.open) dialog.showModal();
  }

  function lightboxStep(step) {
    if (litIds.length < 2) return;
    lightboxIndex = (lightboxIndex + step + litIds.length) % litIds.length;
    lightboxUpdate();
  }

  appEl.addEventListener('submit', function (event) {
    if (!event.target || event.target.id !== 'pin-form') return;
    event.preventDefault();
    var input = document.getElementById('pin-input');
    var pin = input ? input.value.trim() : '';
    var info = pinInfo();
    if (!info) { render(); return; }
    if (!/^\d{4,8}$/.test(pin)) {
      setPinError('PIN 4–8 haneli bir sayı olmalı.');
      if (input) input.focus();
      return;
    }
    setPinError('');
    var button = event.target.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    C.verifyPin(pin, info).then(function (ok) {
      if (!ok) {
        setPinError('PIN yanlış. Bir daha dene.');
        if (input) { input.value = ''; input.focus(); }
        return;
      }
      try { sessionStorage.setItem(UNLOCK_KEY, info.hash); } catch (e) { /* oturumluk açılır */ }
      render();
      window.scrollTo(0, 0);
    }).catch(function () {
      setPinError('PIN kontrol edilemedi; sayfayı yenile.');
    }).then(function () {
      if (button) button.disabled = false;
    });
  });

  appEl.addEventListener('click', function (event) {
    var storeBtn = event.target.closest('[data-store-id]');
    if (storeBtn) {
      var newStore = storeBtn.getAttribute('data-store-id');
      selectedStoreId = newStore;
      try { localStorage.setItem(STORE_KEY, newStore); } catch (e) { /* yok */ }
      render();
      var again = appEl.querySelector('[data-store-id="' + newStore.replace(/"/g, '\\"') + '"]');
      if (again) again.focus();
      return;
    }
    if (event.target.closest('#theme-toggle')) {
      toggleTheme();
      return;
    }
    var openBtn = event.target.closest('[data-shelf-open]');
    if (openBtn) {
      openLightbox(Number(openBtn.getAttribute('data-shelf-open')));
      return;
    }
    if (event.target.closest('[data-retry]')) {
      loadState();
      return;
    }
    if (event.target.closest('[data-lightbox-close]')) {
      var dlg = document.getElementById('lightbox');
      if (dlg) dlg.close();
      return;
    }
    if (event.target.closest('[data-lightbox-prev]')) {
      lightboxStep(-1);
      return;
    }
    if (event.target.closest('[data-lightbox-next]')) {
      lightboxStep(1);
    }
  });

  document.addEventListener('click', function (event) {
    var dialog = event.target.closest ? event.target.closest('dialog.lightbox') : null;
    if (dialog && event.target === dialog) dialog.close();
  });

  document.addEventListener('keydown', function (event) {
    var dialog = document.getElementById('lightbox');
    if (!dialog || !dialog.open) return;
    if (event.key === 'ArrowLeft') lightboxStep(-1);
    if (event.key === 'ArrowRight') lightboxStep(1);
  });

  document.addEventListener('error', function (event) {
    var img = event.target;
    if (img && img.tagName === 'IMG' && img.closest) {
      var tile = img.closest('.shelf__tile');
      if (tile) tile.classList.add('is-missing');
    }
  }, true);

  function setupPolling() {
    window.setInterval(function () {
      if (document.hidden) return;
      var dialog = document.getElementById('lightbox');
      if (dialog && dialog.open) return;
      loadState(true);
    }, POLL_MS);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) {
        var dialog = document.getElementById('lightbox');
        if (dialog && dialog.open) return;
        loadState(true);
      }
    });
  }

  applyStorePreference();
  renderLoading();
  loadState(false);
  setupPolling();
})();
