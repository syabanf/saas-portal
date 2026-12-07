#!/usr/bin/env node
import { readdir, readFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.dirname(fileURLToPath(import.meta.url));
const files=[];
async function walk(dir){for(const ent of await readdir(dir,{withFileTypes:true})){const full=path.join(dir,ent.name);if(ent.isDirectory())await walk(full);else if(/\.(html|css)$/.test(ent.name))files.push(full)}}
await walk(root);
const failures=[];let checked=0;
for(const file of files){const source=await readFile(file,'utf8');for(const m of source.matchAll(/\b(?:href|src)\s*=\s*["']([^"']+)["']/gi)){const raw=m[1].trim();if(!raw||raw.includes('${')||/^(?:[a-z]+:|\/\/|#|data:)/i.test(raw))continue;const target=raw.split(/[?#]/,1)[0];if(!target)continue;if(target.startsWith('admin/'))continue;checked++;try{await access(path.resolve(path.dirname(file),decodeURIComponent(target)))}catch{failures.push(`${path.relative(root,file)} -> ${raw}`)}}}
// Shared chrome links are embedded in app.js and resolve from portal screens.
const app=await readFile(path.join(root,'assets/app.js'),'utf8');for(const m of app.matchAll(/\bhref="([^"]+)"/g)){const raw=m[1];if(raw.includes('${')||/^(?:[a-z]+:|\/\/|#|data:)/i.test(raw)||raw.startsWith('../index.html'))continue;checked++;try{await access(path.resolve(root,'portal',raw))}catch{failures.push(`assets/app.js (portal context) -> ${raw}`)}}
if(failures.length){console.error(`FAIL: ${failures.length} broken relative link(s) (${checked} checked)`);for(const f of failures)console.error(`  ${f}`);process.exit(1)}
console.log(`PASS: ${checked} relative href/src references resolve (admin/*.html placeholders excluded).`);
