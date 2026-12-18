import fs from 'node:fs';
const meta = {
  lastAnalyzedAt: new Date().toISOString(),
  gitCommitHash: '7ba2a7cb90ad02877743f68feb812bbabec5372e',
  version: '1.0.0',
  analyzedFiles: 577
};
fs.writeFileSync('.ua/meta.json', JSON.stringify(meta, null, 2));
