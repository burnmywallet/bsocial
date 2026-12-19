#!/usr/bin/env node
// Builds the sticker catalogue from Microsoft's Fluent Emoji (MIT).
//
// It downloads only the emoji named in allowlist.json, never the whole set, and writes:
//   frontend/public/stickers/fluent-color/v1/<unicode>.svg   the artwork
//   backend/app/data/stickers.json                           the manifest the API serves
//
// Ids are Unicode code points, which is also how Twemoji names its files, so swapping the
// artwork set later means a new directory, a regenerated manifest and one frontend constant.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SET = 'fluent-color/v1';
const RAW = 'https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets';
const ASSET_DIR = path.join(ROOT, 'frontend/public/stickers', SET);
const MANIFEST = path.join(ROOT, 'backend/app/data/stickers.json');

const encode = (name) => encodeURIComponent(name).replace(/%20/g, '%20');

async function fetchText(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response.text();
}

// The repo names each file after the emoji ("star_struck_color.svg"), which does not always
// follow from the folder name, so the file names come from the repository tree in one request.
async function colorFileNames() {
  const tree = await fetch('https://api.github.com/repos/microsoft/fluentui-emoji/git/trees/main').then((r) => r.json());
  const assets = tree.tree.find((entry) => entry.path === 'assets');
  if (!assets) throw new Error('assets directory not found in the Fluent Emoji repository');
  const listing = await fetch(
    `https://api.github.com/repos/microsoft/fluentui-emoji/git/trees/${assets.sha}?recursive=1`,
  ).then((r) => r.json());
  // Emoji with skin tones keep their plain variant under "<name>/Default/Color", so both
  // shapes are collected and the plain one wins when it exists.
  const names = new Map();
  const defaults = new Map();
  for (const entry of listing.tree ?? []) {
    const plain = /^([^/]+)\/(Color\/[^/]+\.svg)$/.exec(entry.path);
    if (plain) names.set(plain[1], plain[2]);
    const skin = /^([^/]+)\/(Default\/Color\/[^/]+\.svg)$/.exec(entry.path);
    if (skin) defaults.set(skin[1], skin[2]);
  }
  for (const [name, file] of defaults) if (!names.has(name)) names.set(name, file);
  if (names.size === 0) throw new Error('no Color SVGs found; the GitHub API may be rate limited');
  return names;
}

async function buildOne(name, filePath) {
  const folder = `${RAW}/${encode(name)}`;
  const metadata = JSON.parse(await fetchText(`${folder}/metadata.json`));
  // Hyphenated, not spaced: a multi-code-point emoji must stay a clean URL segment, and
  // this is also how Twemoji names its files.
  const id = metadata.unicode.trim().toLowerCase().replace(/\s+/g, '-');
  if (!id) throw new Error(`no unicode field for ${name}`);
  const svg = await fetchText(`${folder}/${filePath.split('/').map(encode).join('/')}`);
  await writeFile(path.join(ASSET_DIR, `${id}.svg`), svg);
  return { id, name: metadata.cldr ?? name, group: metadata.group ?? 'Other', url: `/stickers/${SET}/${id}.svg` };
}

const allowlist = JSON.parse(await readFile(path.join(ROOT, 'scripts/stickers/allowlist.json'), 'utf8'));
await mkdir(ASSET_DIR, { recursive: true });
await mkdir(path.dirname(MANIFEST), { recursive: true });

const fileNames = await colorFileNames();
const unknown = allowlist.filter((name) => !fileNames.has(name));
if (unknown.length) throw new Error(`not in the Fluent Emoji set: ${unknown.join(', ')}`);

const items = [];
for (let index = 0; index < allowlist.length; index += 8) {
  const batch = allowlist.slice(index, index + 8);
  items.push(...(await Promise.all(batch.map((name) => buildOne(name, fileNames.get(name))))));
  process.stdout.write(`fetched ${Math.min(index + 8, allowlist.length)}/${allowlist.length}\r`);
}

// Code-point order, not locale order, so the manifest is byte-identical on every machine.
items.sort((a, b) => (a.group === b.group ? (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) : a.group < b.group ? -1 : 1));
const manifest = {
  set: SET,
  licence: 'MIT',
  source: 'Microsoft Fluent Emoji, https://github.com/microsoft/fluentui-emoji',
  items,
};
await writeFile(MANIFEST, JSON.stringify(manifest, null, 2) + '\n');
console.log(`\n${items.length} stickers written to ${path.relative(ROOT, ASSET_DIR)}`);
