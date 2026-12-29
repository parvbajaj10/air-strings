// Folds the page and its three scripts into one file, so an update can never arrive half old, half new.
import { readFileSync, writeFileSync } from 'node:fs';
const read = f => readFileSync(new URL(f, import.meta.url), 'utf8');
const code = ['engine.js', 'sound.js', 'app.js'].map(f => `// ---- ${f} ----\n` + read(f).replace(/^import .*;\n/gm, '').replace(/^export /gm, '')).join('\n');
if (/^\s*(import|export)\s/m.test(code) || code.includes('</script')) throw new Error('build.mjs could not fold the scripts together');
const tag = '<script type="module" src="app.js"></script>', page = read('index.html');
if (page.split(tag).length !== 2) throw new Error('script tag not found in index.html');
writeFileSync(process.argv[2], page.replace(tag, () => `<script type="module">\n${code}</script>`));
