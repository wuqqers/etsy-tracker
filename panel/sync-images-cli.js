'use strict';

/* İlk kurulum / elle senkron: node panel/sync-images-cli.js */
const fs = require('fs');
const path = require('path');
const { syncProductImages } = require('./product-sync');

const ROOT = path.resolve(__dirname, '..');
const configPath = path.join(__dirname, 'config.json');
const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
const outDir = path.join(ROOT, 'docs', config.slug, 'products');
const cachePath = path.join(__dirname, '.cache', 'images.json');

let lastLine = '';
syncProductImages({
  productDir: config.productDir,
  outDir,
  cachePath,
  onProgress(status) {
    const line = `${status.done}/${status.total} · üretilen ${status.generated} · değişmeyen ${status.unchanged} · eksik ${status.missing} · hata ${status.failed}`;
    if (line !== lastLine) {
      lastLine = line;
      process.stdout.write('\r' + line + '   ');
    }
  }
}).then((summary) => {
  process.stdout.write('\n');
  console.log(JSON.stringify(summary, null, 2));
  if (summary.failed > 0) process.exitCode = 1;
}).catch((err) => {
  console.error(err.message);
  process.exit(1);
});
