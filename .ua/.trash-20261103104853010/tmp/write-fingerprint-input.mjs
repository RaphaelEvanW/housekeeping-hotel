import fs from 'node:fs';
const scan = JSON.parse(fs.readFileSync('.ua/intermediate/scan-result.json', 'utf8'));
const input = { projectRoot: process.cwd(), filePaths: scan.files.map(file => file.path), gitCommitHash: '7ba2a7cb90ad02877743f68feb812bbabec5372e' };
fs.writeFileSync('.ua/intermediate/fingerprint-input.json', JSON.stringify(input, null, 2));
console.log(`Fingerprint input: ${input.filePaths.length} files`);
