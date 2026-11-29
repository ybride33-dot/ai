// Builds the static GitHub Pages bundle in ./dist
//  - copies public/ + shared/ and the in-browser simulation (server/room.js, server/bots.js)
//  - rewrites absolute URLs so the site works from /<repo>/ (project Pages)
import { cp, mkdir, rm, readFile, writeFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'dist');
const ROOTS = ['css', 'js', 'fonts', 'shared', 'vendor', 'sim'];

async function copyDir(src, dest) {
  await mkdir(dest, { recursive: true });
  for (const entry of await readdir(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) await copyDir(from, to);
    else if (entry.isFile()) await cp(from, to);
  }
}

function prefixFor(rel) {
  const depth = rel.split('/').length - 1;
  return depth === 0 ? './' : '../'.repeat(depth);
}

async function rewrite(file) {
  const rel = path.relative(OUT, file).split(path.sep).join('/');
  if (!/\.(html|css|js)$/.test(rel)) return;
  const prefix = prefixFor(rel);
  let text = await readFile(file, 'utf8');
  const before = text;
  const re = new RegExp(`(["'(])\\/(${ROOTS.join('|')})\\/`, 'g');
  text = text.replace(re, (_m, q, root) => `${q}${prefix}${root}/`);
  if (rel.endsWith('index.html') && !text.includes('IRONVEIL_STATIC')) {
    text = text.replace('</head>', '<script>window.IRONVEIL_STATIC = true;</script>\n</head>');
  }
  if (text !== before) await writeFile(file, text);
}

async function walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) await walk(p);
    else if (entry.isFile()) await rewrite(p);
  }
}

await rm(OUT, { recursive: true, force: true });
await copyDir(path.join(ROOT, 'public'), OUT);
await copyDir(path.join(ROOT, 'shared'), path.join(OUT, 'shared'));
await mkdir(path.join(OUT, 'sim'), { recursive: true });
for (const file of ['room.js', 'bots.js']) {
  await cp(path.join(ROOT, 'server', file), path.join(OUT, 'sim', file));
}
await walk(OUT);
await writeFile(path.join(OUT, '.nojekyll'), '');
console.log('[pages] dist built');
