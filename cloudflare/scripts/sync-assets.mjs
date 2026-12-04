import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CF_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(CF_ROOT, '..');
const PUBLIC_DIR = path.join(CF_ROOT, 'public');
const DATA_OUT = path.join(CF_ROOT, 'src', 'data', 'catalog_seed.json');

function copyRecursive(src, dst) {
  if (!fs.existsSync(src)) return 0;
  let count = 0;
  fs.mkdirSync(dst, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name);
    const d = path.join(dst, ent.name);
    if (ent.isDirectory()) {
      count += copyRecursive(s, d);
    } else if (ent.isFile()) {
      fs.copyFileSync(s, d);
      count++;
    }
  }
  return count;
}

fs.rmSync(PUBLIC_DIR, { recursive: true, force: true });
fs.mkdirSync(PUBLIC_DIR, { recursive: true });

// 1. Copy web/ HTML shells & /assets/*
const webCount = copyRecursive(path.join(REPO_ROOT, 'web'), PUBLIC_DIR);
// 2. Copy cinematic-web/runtime/* -> public/intro/*
const introCount = copyRecursive(path.join(REPO_ROOT, 'cinematic-web', 'runtime'), path.join(PUBLIC_DIR, 'intro'));
// 3. Copy data/catalog_seed.json -> src/data/catalog_seed.json
fs.mkdirSync(path.dirname(DATA_OUT), { recursive: true });
fs.copyFileSync(path.join(REPO_ROOT, 'data', 'catalog_seed.json'), DATA_OUT);

console.log(`Synced ${webCount} web files + ${introCount} intro files -> public/, plus catalog_seed.json`);
