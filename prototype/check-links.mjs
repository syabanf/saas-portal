#!/usr/bin/env node
import { readdir, readFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const files = [];

async function walk(dir) {
  for (const ent of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) await walk(full);
    else if (/\.(html|css)$/.test(ent.name)) files.push(full);
  }
}

await walk(root);
const failures = [];
let checked = 0;

async function verifyTarget(label, fullTarget) {
  checked++;
  try {
    await access(fullTarget);
  } catch {
    failures.push(label);
  }
}

for (const file of files) {
  const source = await readFile(file, 'utf8');
  for (const m of source.matchAll(/\b(?:href|src)\s*=\s*["']([^"']+)["']/gi)) {
    const raw = m[1].trim();
    if (!raw || raw.includes('${') || /^(?:[a-z]+:|\/\/|#|data:)/i.test(raw)) continue;
    const target = raw.split(/[?#]/, 1)[0];
    if (!target) continue;
    await verifyTarget(
      `${path.relative(root, file)} -> ${raw}`,
      path.resolve(path.dirname(file), decodeURIComponent(target))
    );
  }
}

// Verify hub arrays in index.html
const indexSrc = await readFile(path.join(root, 'index.html'), 'utf8');
for (const [blockName, subdir] of [['portal', 'portal'], ['admin', 'admin']]) {
  const match = indexSrc.match(new RegExp(`const\\s+${blockName}\\s*=\\s*\\[([\\s\\S]*?)\\];`));
  if (match) {
    for (const item of match[1].matchAll(/\['[^']+',\s*'([^']+)'\]/g)) {
      await verifyTarget(`index.html (${blockName}) -> ${subdir}/${item[1]}.html`, path.join(root, subdir, `${item[1]}.html`));
    }
  }
}

// Verify shared shell links in assets/app.js
const app = await readFile(path.join(root, 'assets/app.js'), 'utf8');
for (const [varName, subdir] of [
  ['portalNav', 'portal'],
  ['portalScreens', 'portal'],
  ['adminNav', 'admin'],
  ['adminScreens', 'admin']
]) {
  const match = app.match(new RegExp(`const\\s+${varName}\\s*=\\s*\\[([\\s\\S]*?)\\];`));
  if (match) {
    for (const item of match[1].matchAll(/,\s*'([^']+\.html)'/g)) {
      await verifyTarget(`assets/app.js (${varName}) -> ${subdir}/${item[1]}`, path.join(root, subdir, item[1]));
    }
  }
}

for (const m of app.matchAll(/resolveHref\(\s*'(portal|admin)'\s*,\s*'([^']+)'\s*\)/g)) {
  const target = m[2].split(/[?#]/, 1)[0];
  if (!target) continue;
  await verifyTarget(`assets/app.js resolveHref(${m[1]}) -> ${m[2]}`, path.join(root, m[1], decodeURIComponent(target)));
}

for (const m of app.matchAll(/\bhref="([^"]+)"/g)) {
  const raw = m[1];
  if (raw.includes('${') || /^(?:[a-z]+:|\/\/|#|data:)/i.test(raw) || raw.startsWith('../index.html')) continue;
  await verifyTarget(`assets/app.js -> ${raw}`, path.resolve(root, 'portal', raw));
}

if (failures.length) {
  console.error(`FAIL: ${failures.length} broken relative link(s) (${checked} checked)`);
  for (const f of failures) console.error(`  ${f}`);
  process.exit(1);
}
console.log(`PASS: ${checked} relative href/src references resolve cleanly.`);
