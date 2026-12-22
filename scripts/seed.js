'use strict';

/* Gerçek açılış verileri: MarryHome, Ürün 1–116, 8 yüklendi (dün 4 + bugün 4). */
const fs = require('fs');
const path = require('path');
const C = require('../docs/assets/tracker-core.js');

const ROOT = path.resolve(__dirname, '..');
const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'panel', 'config.json'), 'utf8'));
const statePath = path.join(ROOT, 'docs', config.slug, 'data.json');

const now = new Date();
const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);

const state = {
  version: 1,
  updatedAt: now.toISOString(),
  settings: {
    siteTitle: 'Etsy Tracker',
    defaultUnitPrice: 20,
    currency: '₺',
    pin: null
  },
  stores: [
    { id: 'store-marryhome', name: 'MarryHome', nextProductNumber: 117 }
  ],
  packages: [
    {
      id: 'pkg-marryhome-1',
      storeId: 'store-marryhome',
      name: 'Ürün 1–116',
      rangeStart: 1,
      rangeEnd: 116,
      target: 116,
      unitPrice: 20,
      currency: '₺',
      status: 'active',
      startedAt: yesterday.toISOString(),
      archivedAt: null,
      manual: false,
      entries: [
        { id: C.newId('e'), count: 4, at: yesterday.toISOString(), kind: 'upload' },
        { id: C.newId('e'), count: 4, at: now.toISOString(), kind: 'upload' }
      ],
      notes: []
    }
  ]
};

fs.writeFileSync(statePath, JSON.stringify(state, null, 2) + '\n', 'utf8');
const pkg = state.packages[0];
const d = C.derivePackage(pkg, now);
const pace = C.paceOf(pkg, now);
console.log(JSON.stringify({
  statePath,
  uploaded: d.uploaded,
  target: d.target,
  todayCount: d.todayCount,
  percent: d.percent,
  earned: d.earned,
  packageValue: d.packageValue,
  dailyRate: pace.dailyRate,
  daysLeft: pace.daysLeft,
  eta: pace.etaKey ? C.formatLongDate(pace.etaKey) : null,
  last7: pace.days.map((x) => x.weekday + ':' + x.count)
}, null, 2));
