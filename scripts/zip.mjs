import { deflateRawSync } from 'node:zlib';

/** Dependency-free ZIP32 writer: UTF-8 names, fixed 1980-01-01 dates, normal files only. */
export function createZip(entries) {
  const files = [...entries].sort((a, b) => Buffer.compare(Buffer.from(a.name), Buffer.from(b.name)));
  if (files.length > 65535) throw new Error('ZIP32 entry limit exceeded.');
  const local = [], central = [], names = new Set();
  let offset = 0;
  for (const entry of files) {
    if (typeof entry.name !== 'string' || !entry.name || entry.name.startsWith('/') || entry.name.includes('\\') || entry.name.includes('\0') || entry.name.split('/').some(segment => !segment || segment === '..' || segment === '.') || /^[A-Za-z]:/.test(entry.name)) throw new Error('Unsafe ZIP path.');
    const folded = entry.name.normalize('NFC').toLowerCase();
    if (names.has(folded)) throw new Error('Duplicate ZIP filename.');
    names.add(folded);
    const name = Buffer.from(entry.name, 'utf8');
    const data = Buffer.from(entry.data);
    const compressed = deflateRawSync(data, { level: 9 });
    if (name.length > 65535 || data.length > 0xffffffff || compressed.length > 0xffffffff || offset > 0xffffffff) throw new Error('ZIP32 size limit exceeded.');
    const checksum = crc32(data);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0); header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0x0800, 6); header.writeUInt16LE(8, 8);
    header.writeUInt16LE(0x0021, 12); header.writeUInt32LE(checksum, 14);
    header.writeUInt32LE(compressed.length, 18); header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(name.length, 26);
    local.push(header, name, compressed);
    const directory = Buffer.alloc(46);
    directory.writeUInt32LE(0x02014b50, 0); directory.writeUInt16LE(0x0314, 4);
    directory.writeUInt16LE(20, 6); directory.writeUInt16LE(0x0800, 8);
    directory.writeUInt16LE(8, 10); directory.writeUInt16LE(0x0021, 14);
    directory.writeUInt32LE(checksum, 16); directory.writeUInt32LE(compressed.length, 20);
    directory.writeUInt32LE(data.length, 24); directory.writeUInt16LE(name.length, 28);
    directory.writeUInt32LE((0o100644 << 16) >>> 0, 38); directory.writeUInt32LE(offset, 42);
    central.push(directory, name);
    offset += header.length + name.length + compressed.length;
  }
  const directory = Buffer.concat(central);
  if (directory.length > 0xffffffff || offset + directory.length > 0xffffffff) throw new Error('ZIP32 directory size limit exceeded.');
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}

function crc32(data) {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
