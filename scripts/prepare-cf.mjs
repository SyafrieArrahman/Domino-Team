#!/usr/bin/env node
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLIENT_DIR = path.join(ROOT, 'client-3d');
const DIST_DIR = path.join(CLIENT_DIR, 'dist');
const OUT = path.join(ROOT, '.cf-public');

console.log('[prepare-cf] Building 3D client (client-3d)...');
const hasLock = fs.existsSync(path.join(CLIENT_DIR, 'package-lock.json'));
const hasNodeModules = fs.existsSync(path.join(CLIENT_DIR, 'node_modules'));

if (!hasNodeModules) {
  execSync(hasLock ? 'npm --prefix client-3d ci --include=dev' : 'npm --prefix client-3d install --include=dev', {
    cwd: ROOT,
    stdio: 'inherit',
  });
}

execSync('npm --prefix client-3d run build', {
  cwd: ROOT,
  stdio: 'inherit',
});

if (!fs.existsSync(DIST_DIR)) {
  throw new Error(`[prepare-cf] Build output missing: ${DIST_DIR}`);
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
fs.cpSync(DIST_DIR, OUT, { recursive: true });

console.log(`[prepare-cf] Built clean 3D static assets in ${OUT}`);
