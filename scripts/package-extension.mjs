import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/**
 * Zero-dependency cross-platform ZIP packager for Chrome Web Store submission.
 * Packages apps/extension/dist into release/youcap-extension-v<version>.zip.
 */

const rootDir = path.resolve(import.meta.dirname, '..');
const distDir = path.join(rootDir, 'apps', 'extension', 'dist');
const manifestPath = path.join(distDir, 'manifest.json');
const releaseDir = path.join(rootDir, 'release');

if (!fs.existsSync(manifestPath)) {
  console.error('Missing apps/extension/dist/manifest.json — run `npm run build` first.');
  process.exit(1);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const version = manifest.version || '0.0.0';
const outFile = path.join(releaseDir, `youcap-extension-v${version}.zip`);

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function collectFiles(dir, base = '') {
  const entries = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = base ? `${base}/${entry.name}` : entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      entries.push(...collectFiles(full, rel));
    } else if (!entry.name.endsWith('.map')) {
      entries.push({ rel, full });
    }
  }
  return entries;
}

const files = collectFiles(distDir);
const localParts = [];
const centralParts = [];
let offset = 0;

for (const file of files) {
  const nameBuf = Buffer.from(file.rel, 'utf8');
  const raw = fs.readFileSync(file.full);
  const compressed = zlib.deflateRawSync(raw, { level: 9 });
  const crc = crc32(raw);

  const localHeader = Buffer.alloc(30);
  localHeader.writeUInt32LE(0x04034b50, 0);
  localHeader.writeUInt16LE(20, 4); // version needed
  localHeader.writeUInt16LE(0, 6); // flags
  localHeader.writeUInt16LE(8, 8); // deflate
  localHeader.writeUInt16LE(0, 10); // mod time
  localHeader.writeUInt16LE(0, 12); // mod date
  localHeader.writeUInt32LE(crc, 14);
  localHeader.writeUInt32LE(compressed.length, 18);
  localHeader.writeUInt32LE(raw.length, 22);
  localHeader.writeUInt16LE(nameBuf.length, 26);
  localHeader.writeUInt16LE(0, 28);

  localParts.push(localHeader, nameBuf, compressed);

  const centralHeader = Buffer.alloc(46);
  centralHeader.writeUInt32LE(0x02014b50, 0);
  centralHeader.writeUInt16LE(20, 4);
  centralHeader.writeUInt16LE(20, 6);
  centralHeader.writeUInt16LE(0, 8);
  centralHeader.writeUInt16LE(8, 10);
  centralHeader.writeUInt16LE(0, 12);
  centralHeader.writeUInt16LE(0, 14);
  centralHeader.writeUInt32LE(crc, 16);
  centralHeader.writeUInt32LE(compressed.length, 20);
  centralHeader.writeUInt32LE(raw.length, 24);
  centralHeader.writeUInt16LE(nameBuf.length, 28);
  centralHeader.writeUInt16LE(0, 30);
  centralHeader.writeUInt16LE(0, 32);
  centralHeader.writeUInt16LE(0, 34);
  centralHeader.writeUInt16LE(0, 36);
  centralHeader.writeUInt32LE(0, 38);
  centralHeader.writeUInt32LE(offset, 42);

  centralParts.push(centralHeader, nameBuf);
  offset += localHeader.length + nameBuf.length + compressed.length;
}

const centralSize = centralParts.reduce((sum, b) => sum + b.length, 0);
const eocd = Buffer.alloc(22);
eocd.writeUInt32LE(0x06054b50, 0);
eocd.writeUInt16LE(0, 4);
eocd.writeUInt16LE(0, 6);
eocd.writeUInt16LE(files.length, 8);
eocd.writeUInt16LE(files.length, 10);
eocd.writeUInt32LE(centralSize, 12);
eocd.writeUInt32LE(offset, 16);
eocd.writeUInt16LE(0, 20);

fs.mkdirSync(releaseDir, { recursive: true });
const zipBuf = Buffer.concat([...localParts, ...centralParts, eocd]);
fs.writeFileSync(outFile, zipBuf);
console.log(`Packaged ${files.length} files -> ${path.relative(rootDir, outFile)} (${(zipBuf.length / 1024).toFixed(1)} KiB)`);
