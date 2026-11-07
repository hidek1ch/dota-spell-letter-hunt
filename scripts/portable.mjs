import { readFile, writeFile, mkdir, readdir, lstat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createZip } from './zip.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dist = path.join(root, 'dist');
let html = await readFile(path.join(dist, 'index.html'), 'utf8');
const scriptTag = html.match(/<script\b[^>]*\bsrc="([^"]+)"[^>]*><\/script>/);
const styleTag = html.match(/<link\b[^>]*\brel="stylesheet"[^>]*\bhref="([^"]+)"[^>]*>/);
if (!scriptTag || !styleTag) throw new Error('Expected one bundled script and stylesheet in dist/index.html.');
// Vite emits public URLs under its base; map them back to local dist assets.
const assetsOffset = scriptTag[1].lastIndexOf('assets/');
if (assetsOffset < 0) throw new Error('Expected Vite assets/ directory.');
const publicBase = scriptTag[1].slice(0, assetsOffset);
function asset(relative) {
  if (!relative.startsWith(publicBase)) throw new Error('Asset did not match the Vite public base.');
  const resolved = path.resolve(dist, relative.slice(publicBase.length));
  if (!resolved.startsWith(dist + path.sep)) throw new Error('Asset escaped dist directory.');
  return resolved;
}
const script = await readFile(asset(scriptTag[1]), 'utf8');
const style = await readFile(asset(styleTag[1]), 'utf8');
if (/\b(?:import|export)\s+(?:["'{*]|\w+\s+from)/.test(script)) throw new Error('Portable build must not have external module imports.');
// Read the data literal rather than importing browser/TypeScript code in Node.
const manifestSource = await readFile(path.join(root, 'src/prologue/AssetManifest.ts'), 'utf8');
const manifestLiteral = manifestSource.match(/export const PROLOGUE_ASSETS = (\[[\s\S]*?\]) as const satisfies readonly PrologueAsset\[\];/);
if (!manifestLiteral) throw new Error('Expected the generated curated prologue asset manifest.');
const manifest = JSON.parse(manifestLiteral[1]);
if (!Array.isArray(manifest) || !manifest.length || manifest.length > 100) throw new Error('Invalid curated asset count.');
const embeddedAssets = Object.create(null);
for (const entry of manifest) {
  if (typeof entry.path !== 'string' || !/^assets\/prologue\/[a-z0-9/-]+\.png$/.test(entry.path) || entry.path.includes('..')) throw new Error('Unsafe portable asset path.');
  if (Object.hasOwn(embeddedAssets, entry.path)) throw new Error('Duplicate portable asset path.');
  const file = await readFile(asset(publicBase + entry.path));
  if (!file.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw new Error('Portable manifest item is not PNG: ' + entry.path);
  if (file.readUInt32BE(16) !== entry.width || file.readUInt32BE(20) !== entry.height) throw new Error('Portable asset dimensions mismatch: ' + entry.path);
  embeddedAssets[entry.path] = `data:image/png;base64,${file.toString('base64')}`;
}
const embeddedScript = `<script data-embedded-assets="prologue-v01">window.__NP_EMBEDDED_ASSETS=Object.freeze(${JSON.stringify(embeddedAssets).replace(/</g, '\\u003c')});</script>`;
html = html.replace(scriptTag[0], () => `${embeddedScript}\n<script type="module">${script.replace(/<\/script/gi, '<\\/script')}</script>`);
html = html.replace(styleTag[0], () => `<style>${style.replace(/<\/style/gi, '<\\/style')}</style>`);
const icon = await readFile(path.join(dist, 'favicon.svg'));
html = html.replace(/<link\b[^>]*rel="icon"[^>]*>/, `<link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,${icon.toString('base64')}">`);
const notices = await readFile(path.join(dist, 'THIRD_PARTY_LICENSES.txt'), 'utf8');
if (notices.includes('-->')) throw new Error('Unexpected comment terminator in notices.');
html = html.replace('</html>', `<!--\n${notices}\n-->\n</html>`);
const output = path.join(root, 'release');
await mkdir(output, { recursive: true });
await writeFile(path.join(output, 'START_GAME.html'), html, { mode: 0o644 });
await writeFile(path.join(output, 'THIRD_PARTY_LICENSES.txt'), notices, { mode: 0o644 });
await writeFile(path.join(output, 'READ_ME.txt'), `НАСЛЕДИЕ ПЕЧАТИ — портативная версия 0.1\n\n1. Сохраните START_GAME.html на компьютер.\n2. Откройте его двойным щелчком в Chrome или Edge.\n3. Нажмите «Новая игра»; сохранённый пролог открывает «Продолжить».\n\nИнтернет, Node.js, установка библиотек и сервер не требуются.\nФайл должен иметь расширение .html (не .html.txt).\nВсе 28 отобранных PNG встроены в HTML; сырой архив и превью не нужны.\n\nWASD/стрелки — движение; J/ЛКМ — атака; Shift/K — защита;\nпробел — уклонение; E — дверь/разговор/осмотр; I — инвентарь;\nM — карта; Tab — журнал; Esc — пауза.\n\nСохранение остаётся в локальном хранилище выбранного браузера.\nЕсли браузер не открывает файл, используйте правую кнопку мыши →\n«Открыть с помощью» → Chrome или Edge.\n`, { mode: 0o644 });
console.log(`Created release/START_GAME.html (${Buffer.byteLength(html)} bytes), ${Object.keys(embeddedAssets).length} embedded prologue PNGs, no external assets.`);

// Keep both downloadable archives in sync every time npm run portable runs.
const credits = await readFile(path.join(root, 'CREDITS.md'));
await writeFile(path.join(output, 'CREDITS.md'), credits, { mode: 0o644 });
const portableFiles = ['START_GAME.html', 'READ_ME.txt', 'THIRD_PARTY_LICENSES.txt', 'CREDITS.md'];
const pcEntries = await Promise.all(portableFiles.map(async name => ({ name, data: await readFile(path.join(output, name)) })));
const pcZip = createZip(pcEntries);
await writeFile(path.join(output, 'nasledie-pechati-PC.zip'), pcZip, { mode: 0o644 });

const sourceNames = [];
const excluded = new Set(['.git', 'node_modules', 'tools', 'artifacts', '__pycache__', 'dist']);
async function collect(relative) {
  const resolved = path.resolve(root, relative);
  if (!resolved.startsWith(root + path.sep)) throw new Error('Source archive path escaped project.');
  const info = await lstat(resolved);
  if (info.isSymbolicLink()) throw new Error('Source archive refuses symlinks: ' + relative);
  if (info.isDirectory()) {
    for (const name of await readdir(resolved)) {
      if (excluded.has(name) || name.toLowerCase().endsWith('.zip') || name.endsWith('.pyc') || name.endsWith('.log')) continue;
      await collect(relative + '/' + name);
    }
  } else if (info.isFile()) sourceNames.push(relative);
}
for (const directory of ['src', 'public', 'docs', 'tests', 'scripts', '.github']) {
  try { await collect(directory); } catch (error) { if (error.code !== 'ENOENT') throw error; }
}
for (const name of ['package.json', 'package-lock.json', 'vite.config.ts', 'tsconfig.json', 'index.html', 'README.md', 'CREDITS.md', 'CASTLE.md', '.gitignore']) {
  try { await collect(name); } catch (error) { if (error.code !== 'ENOENT') throw error; }
}
for (const name of portableFiles) await collect('release/' + name);
const sourceEntries = await Promise.all(sourceNames.map(async name => ({ name, data: await readFile(path.join(root, name)) })));
const sourceZip = createZip(sourceEntries);
await writeFile(path.join(output, 'nasledie-pechati-source.zip'), sourceZip, { mode: 0o644 });
console.log(`Created release/nasledie-pechati-PC.zip (${pcZip.length} bytes, ${pcEntries.length} files) and nasledie-pechati-source.zip (${sourceZip.length} bytes, ${sourceEntries.length} files).`);
