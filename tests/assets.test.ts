import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, realpathSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sep } from 'node:path';
import { inflateSync } from 'node:zlib';
import { PROLOGUE_ASSETS, PROLOGUE_DIRECTIONS, prologueAssetUrl } from '../src/prologue/AssetManifest';

const root = fileURLToPath(new URL('../public/', import.meta.url));

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Decode the curated 8-bit RGBA PNGs, including row filters and every chunk's CRC. */
function decodePng(path: string): { width: number; height: number; rgba: Buffer } {
  const png = readFileSync(root + path);
  assert.deepEqual(png.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
  assert.equal(png[24], 8, '8-bit source');
  assert.equal(png[25], 6, 'RGBA source');
  assert.equal(png[28], 0, 'No interlacing');
  const chunks: Buffer[] = [];
  let ended = false;
  for (let offset = 8; offset < png.length;) {
    const length = png.readUInt32BE(offset), type = png.toString('ascii', offset + 4, offset + 8);
    assert.ok(offset + length + 12 <= png.length, 'Whole chunk is present');
    assert.equal(crc32(png.subarray(offset + 4, offset + 8 + length)), png.readUInt32BE(offset + 8 + length), type + ' CRC');
    if (type === 'IDAT') chunks.push(png.subarray(offset + 8, offset + 8 + length));
    if (type === 'IEND') ended = true;
    offset += length + 12;
  }
  assert.ok(ended, 'PNG end chunk present');
  const raw = inflateSync(Buffer.concat(chunks)), stride = width * 4;
  assert.equal(raw.length, (stride + 1) * height);
  const rgba = Buffer.alloc(stride * height);
  const paeth = (a: number, b: number, c: number): number => {
    const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    assert.ok(filter <= 4, 'Known PNG row filter');
    for (let x = 0; x < stride; x++) {
      const index = y * stride + x;
      const a = x >= 4 ? rgba[index - 4] : 0;
      const b = y > 0 ? rgba[index - stride] : 0;
      const c = y > 0 && x >= 4 ? rgba[index - stride - 4] : 0;
      const addition = [0, a, b, Math.floor((a + b) / 2), paeth(a, b, c)][filter];
      rgba[index] = (raw[y * (stride + 1) + x + 1] + addition) & 255;
    }
  }
  return { width, height, rgba };
}

test('curated manifest has unique safe case-sensitive public paths and no concepts or preview imports', () => {
  assert.equal(new Set(PROLOGUE_ASSETS.map(asset => asset.key)).size, PROLOGUE_ASSETS.length);
  assert.equal(new Set(PROLOGUE_ASSETS.map(asset => asset.path.toLowerCase())).size, PROLOGUE_ASSETS.length);
  for (const asset of PROLOGUE_ASSETS) {
    assert.match(asset.path, /^assets\/prologue\/[a-z0-9/-]+\.png$/);
    assert.ok(!asset.path.includes('..'));
    assert.ok(realpathSync(root + asset.path).startsWith(realpathSync(root) + sep));
    const segments = asset.path.split('/');
    let directory = root;
    for (const part of segments) {
      assert.ok(readdirSync(directory).includes(part), `Exact-case file part: ${part}`);
      directory += part + '/';
    }
    assert.ok(!/previews|animated_concepts|cultist|animated_armor|stone_guardian|seal_ring|pendant/i.test(asset.sourcePath));
    assert.equal(prologueAssetUrl(asset.path), '/' + asset.path);
  }
});

test('every runtime asset decodes with valid CRC, correct dimensions and actual visible pixels', () => {
  for (const asset of PROLOGUE_ASSETS) {
    const image = decodePng(asset.path);
    assert.deepEqual([image.width, image.height], [asset.width, asset.height], asset.key);
    let visible = 0, transparent = 0;
    for (let i = 3; i < image.rgba.length; i += 4) {
      if (image.rgba[i]) visible++; else transparent++;
    }
    assert.ok(visible > 50, asset.key + ' visible pixels');
    if (asset.key.startsWith('p-floor-')) assert.equal(transparent, 0, 'No floor transparency holes');
    else assert.ok(transparent > 20, asset.key + ' has true transparent background');
  }
});

test('portable asset map supplies PNG data URLs and absent entries keep the ordinary Vite path', () => {
  const globals = globalThis as unknown as { window?: { __NP_EMBEDDED_ASSETS?: Record<string, string> } };
  const previous = globals.window;
  const asset = PROLOGUE_ASSETS[0];
  const encoded = 'data:image/png;base64,' + readFileSync(root + asset.path).toString('base64');
  try {
    globals.window = { __NP_EMBEDDED_ASSETS: { [asset.path]: encoded } };
    assert.equal(prologueAssetUrl(asset.path), encoded);
    assert.equal(prologueAssetUrl('/' + asset.path), encoded);
    assert.equal(prologueAssetUrl(PROLOGUE_ASSETS[1].path), '/' + PROLOGUE_ASSETS[1].path);
    globals.window.__NP_EMBEDDED_ASSETS![asset.path] = 'https://unexpected.invalid/file.png';
    assert.equal(prologueAssetUrl(asset.path), '/' + asset.path, 'Only the PNG data URI embedding is consumed');
  } finally {
    if (previous) globals.window = previous; else delete globals.window;
  }
});

test('all character atlases contain 12 aligned nonempty frames, walk variation and four distinct facings', () => {
  assert.deepEqual(PROLOGUE_DIRECTIONS, { down: 0, up: 3, left: 6, right: 9 });
  for (const asset of PROLOGUE_ASSETS) {
    if (asset.kind !== 'spritesheet') continue;
    const { width, rgba } = decodePng(asset.path);
    assert.equal(asset.frameWidth, 32); assert.equal(asset.frameHeight, 44);
    assert.equal(asset.endFrame, 11); assert.equal(asset.width, 32 * 12);
    const frames: Buffer[] = [];
    for (let frame = 0; frame < 12; frame++) {
      const pixels = Buffer.alloc(32 * 44 * 4);
      for (let y = 0; y < 44; y++) rgba.copy(pixels, y * 32 * 4, (y * width + frame * 32) * 4, (y * width + frame * 32 + 32) * 4);
      let bottom = -1, count = 0;
      for (let i = 3; i < pixels.length; i += 4) if (pixels[i]) { bottom = Math.floor(i / (32 * 4)); count++; }
      assert.ok(count > 150, asset.key + ' nonempty frame ' + frame);
      assert.ok(bottom >= 40 && bottom <= 43, asset.key + ' stable feet anchor');
      frames.push(pixels);
    }
    for (const start of Object.values(PROLOGUE_DIRECTIONS)) assert.ok(!frames[start].equals(frames[start + 1]) || !frames[start + 1].equals(frames[start + 2]), asset.key + ' walk pose changes');
    assert.ok(!frames[1].equals(frames[4]), asset.key + ' front/back differ');
    assert.ok(!frames[7].equals(frames[10]), asset.key + ' left/right differ');
  }
});
