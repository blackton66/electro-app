/* package.json: main=main.cjs (корень), конфиг только в yml, скрипты icon/exe:dev/exe. */
import fs from 'node:fs';
const p = 'package.json';
const j = JSON.parse(fs.readFileSync(p, 'utf8'));
j.main = 'main.cjs';
delete j.build;
if (!j.description) j.description = 'ElectroCalc — планирование электрики, сметы и учёт работ';
if (!j.author) j.author = 'blackton66';
j.scripts = j.scripts || {};
if (!j.scripts.dev) j.scripts.dev = 'vite';
if (!j.scripts.build) j.scripts.build = 'tsc -b && vite build';
j.scripts.icon = 'node scripts/make-icon.mjs';
j.scripts['exe:dev'] = 'electron .';
j.scripts.exe = 'npm run icon && npm run build && electron-builder --win';
fs.writeFileSync(p, JSON.stringify(j, null, 2) + '\n');
console.log('package.json: main=main.cjs (корень), build удалено, скрипты icon/exe:dev/exe');