#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, '.cf-public');

const PUBLIC_FILES = [
  'index.html',
  'styles.css',
  'styles-first-person.css',
  'styles-graybox-pov.css',
  'styles-cartoon-world.css',
  'manifest.webmanifest',
  'sw.js',
  'favicon.svg',
];

const PUBLIC_DIRS = ['js', 'audio', 'icons'];

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

for (const file of PUBLIC_FILES) {
  const src = path.join(ROOT, file);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(OUT, file));
  }
}

for (const dir of PUBLIC_DIRS) {
  const srcDir = path.join(ROOT, dir);
  const dstDir = path.join(OUT, dir);
  if (fs.existsSync(srcDir)) {
    fs.cpSync(srcDir, dstDir, { recursive: true });
  }
}

console.log(`[prepare-cf] Built clean static assets in ${OUT}`);
