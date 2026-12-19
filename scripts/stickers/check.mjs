#!/usr/bin/env node
// Fails if the manifest and the artwork on disk disagree, so the catalogue cannot drift.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const manifest = JSON.parse(await readFile(path.join(ROOT, 'backend/app/data/stickers.json'), 'utf8'));
const assetDir = path.join(ROOT, 'frontend/public/stickers', manifest.set);

const files = new Set((await readdir(assetDir)).filter((name) => name.endsWith('.svg')));
const ids = new Set(manifest.items.map((item) => `${item.id}.svg`));

const missingFiles = [...ids].filter((id) => !files.has(id));
const orphanFiles = [...files].filter((file) => !ids.has(file));
const badUrls = manifest.items.filter((item) => item.url !== `/stickers/${manifest.set}/${item.id}.svg`);

if (missingFiles.length || orphanFiles.length || badUrls.length) {
  console.error('sticker catalogue mismatch', { missingFiles, orphanFiles, badUrls: badUrls.map((i) => i.id) });
  process.exit(1);
}
console.log(`sticker catalogue ok: ${ids.size} items, ${files.size} files`);
