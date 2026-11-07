#!/usr/bin/env python3
"""Deterministic NP package audit. Requires Python 3 + Pillow; never executes archive files."""
from __future__ import annotations
import argparse
import csv
import hashlib
import io
import json
import re
import stat
import unicodedata
import zipfile
from collections import Counter
from pathlib import Path, PurePosixPath
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / 'tools/asset_inventory_raw'
ENV = '02_world_environment/legacy_seal_environment/'
CHARS = '01_characters_animations/01_early_game_sketches/'

# Selected only after viewing all 100 environment objects and all 9 small atlases.
# "approved" means technically suitable for this prototype, not a new author-approved design.
SELECTION: dict[str, dict] = {}

def select(source: str, key: str, runtime: str, use: str, status: str = 'approved') -> None:
    SELECTION[source] = {'key':key,'runtime_path':'assets/prologue/'+runtime,'use':use,
                         'status':status,'reason':'Visually reviewed clean PNG; prototype use only',
                         'QA_status':'CRC + decode + visual contact-sheet PASS; browser checked separately'}

for filename,key,use in [
    ('01_hero_atlas.png','p-hero','Young human protagonist; no powers or cursed armour'),
    ('02_heir_atlas.png','p-heir','Second heir; no keeper ring'),
    ('03_recruit_atlas.png','p-recruit','Recruit / scribe / helper TEMP role assignment'),
    ('04_knight_atlas.png','p-knight','Mentor / father / armorer TEMP role assignment'),
]: select(CHARS+filename,key,'characters/'+key[2:]+'.png',use)

for folder,filename,key,use in [
    ('05_terrain_tiles','castle_cobblestone_dark.png','p-floor-stone','Courtyard paving'),
    ('05_terrain_tiles','castle_flagstone.png','p-floor-castle','Interior paving'),
    ('05_terrain_tiles','forest_grass.png','p-floor-grass','Road verges'),
    ('05_terrain_tiles','trade_road_dirt.png','p-floor-dirt','Trade road surface'),
    ('05_terrain_tiles','road_gravel.png','p-floor-gravel','Gravel/scuffed road'),
    ('01_castle','training_dummy.png','p-dummy','Training courtyard'),
    ('01_castle','weapons_rack.png','p-rack','Armory training weapons'),
    ('02_capital','wooden_crate.png','p-crate','Supplies / road evidence surroundings'),
    ('02_capital','wooden_barrel.png','p-barrel','Castle and road supplies'),
    ('02_capital','wood_chest.png','p-chest','Armory storage'),
    ('02_capital','wood_counter.png','p-bench','Simple wooden bench/counter TEMP furniture role'),
    ('03_trade_road','pine_tree.png','p-tree','Roadside vegetation'),
    ('03_trade_road','green_shrub.png','p-bush','Roadside bushes'),
    ('03_trade_road','rock_pair.png','p-rock','Roadside stones'),
    ('02_capital','merchant_cart.png','p-cart','Abandoned cart, mundane investigation'),
    ('03_trade_road','wood_signpost.png','p-sign','Road direction sign'),
    ('01_castle','wall_torch.png','p-torch','Castle lighting decoration'),
    ('01_castle','guard_banner_blue.png','p-banner','Neutral castle banner; heraldry TEMP'),
    ('02_capital','bookshelf.png','p-bookshelf','Guardroom shelves'),
    ('02_capital','writing_desk.png','p-desk','Scribe desk'),
    ('02_capital','anvil.png','p-anvil','Armory anvil'),
    ('04_story_objects','campfire.png','p-campfire','Mundane road camp; no ritual use'),
    ('01_castle','oak_door.png','p-door','Doorway sprite'),
]: select(ENV+folder+'/'+filename,key,('terrain/' if folder=='05_terrain_tiles' else 'props/')+key[2:]+'.png',use)

for metadata in SELECTION.values():
    if metadata['key'] in ['p-rack','p-desk','p-bench','p-bookshelf']:
        metadata['use'] = 'OPTIONAL_UNUSED: reviewed source retained; current planar renderer uses ART_PLACEHOLDER schematic to match collision footprint'

def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()

def checked_infos(archive: zipfile.ZipFile) -> list[zipfile.ZipInfo]:
    infos = archive.infolist()
    if len(infos) > 300:
        raise ValueError('Archive entry count exceeds 300')
    names: set[str] = set()
    total = 0
    for item in infos:
        name = item.filename
        path = PurePosixPath(name)
        if path.is_absolute() or '..' in path.parts or '\\' in name or '\0' in name or re.match(r'^[A-Za-z]:', name):
            raise ValueError(f'Unsafe path: {name!r}')
        if stat.S_ISLNK(item.external_attr >> 16) or (item.flag_bits & 1):
            raise ValueError(f'Symlink or encrypted entry: {name}')
        folded = unicodedata.normalize('NFC', name).casefold()
        if folded in names:
            raise ValueError(f'Duplicate case/Unicode path: {name}')
        names.add(folded)
        total += item.file_size
        if item.file_size > 20_000_000 or item.file_size / max(item.compress_size, 1) > 200:
            raise ValueError(f'Size/compression limit: {name}')
    if total > 200_000_000:
        raise ValueError('Archive uncompressed size exceeds 200 MB')
    bad = archive.testzip()
    if bad:
        raise ValueError(f'CRC mismatch: {bad}')
    return infos

def extract(archive: zipfile.ZipFile, infos: list[zipfile.ZipInfo]) -> Path:
    destination = RAW / 'source'
    destination.mkdir(parents=True, exist_ok=True)
    for item in infos:
        target = destination.joinpath(*PurePosixPath(item.filename).parts)
        if destination.resolve() not in target.resolve().parents:
            raise ValueError(f'Escaping destination: {item.filename}')
        if item.is_dir():
            target.mkdir(parents=True, exist_ok=True)
            continue
        data = archive.read(item)
        if target.exists() and digest(target.read_bytes()) != digest(data):
            raise ValueError(f'Refusing to overwrite changed raw file: {target}')
        target.parent.mkdir(parents=True, exist_ok=True)
        if not target.exists():
            target.write_bytes(data)
    return destination

def image_info(data: bytes) -> dict:
    with Image.open(io.BytesIO(data)) as check:
        check.verify()
    with Image.open(io.BytesIO(data)) as image:
        info = {'format': image.format, 'width': image.width, 'height': image.height,
                'mode': image.mode, 'frames': getattr(image, 'n_frames', 1)}
        for frame in range(info['frames']):
            image.seek(frame)
            image.load()
        image.seek(0)
        rgba = image.convert('RGBA')
        alpha = rgba.getchannel('A')
        hist = alpha.histogram()
        info.update(alpha_channel='A' in image.getbands() or 'transparency' in image.info,
                    alpha_min=alpha.getextrema()[0], alpha_max=alpha.getextrema()[1],
                    transparent_pixels=hist[0], partial_alpha_pixels=sum(hist[1:255]),
                    decoded=True)
        if image.size == (384, 44):
            info['atlas_frames'] = 12
            info['frame_width'], info['frame_height'] = 32, 44
            info['frame_bboxes'] = json.dumps([rgba.crop((i*32,0,(i+1)*32,44)).getbbox() for i in range(12)])
        return info

def default_status(path: str) -> tuple[str, str]:
    if '/07_previews/' in path:
        return 'rejected', 'Preview/labelled collage; forbidden as runtime object'
    if '/02_animated_concepts/' in path:
        return 'rejected', 'Illustrative card/concept, background/text; not a clean game atlas'
    if any(word in path for word in ['cultist', 'animated_armor', 'stone_guardian']):
        return 'unused', 'Unapproved enemy/story role; excluded from prologue'
    if '/04_story_objects/' in path:
        return 'unused', 'Future/unapproved story object; excluded from prologue'
    if '/06_reference_scenes/' in path or '/03_reference/' in path or 'mockup' in path or 'variants' in path or 'roster' in path:
        return 'unused', 'Reference only, never a map or game character'
    return 'unused', 'Not selected for this slice; original retained'

def contacts(rows: list[dict], source: Path) -> None:
    out = RAW / 'contacts'
    out.mkdir(exist_ok=True)
    env = [r for r in rows if r['source_path'].startswith(ENV) and any('/'+g+'/' in r['source_path'] for g in ['01_castle','02_capital','03_trade_road','04_story_objects','05_terrain_tiles'])]
    for start in range(0, len(env), 25):
        sheet = Image.new('RGB', (1000, 1000), '#26353b')
        draw = ImageDraw.Draw(sheet)
        for i, row in enumerate(env[start:start+25]):
            x, y = i % 5 * 200, i // 5 * 200
            image = Image.open(source / row['source_path']).convert('RGBA')
            image.thumbnail((174, 155), Image.Resampling.NEAREST)
            sheet.paste(image, (x + (200-image.width)//2, y + 10), image)
            draw.text((x+7,y+169),Path(row['source_path']).name[:27],fill='#e4dcc9')
            draw.text((x+7,y+184),f"{row['width']}x{row['height']} A:{row['transparent_pixels']}",fill='#a5b7b5')
        sheet.save(out / f'environment-{start//25+1}.png')
    atlases = [r for r in rows if r.get('atlas_frames')]
    sheet = Image.new('RGB',(1220,len(atlases)*150),'#26353b'); draw = ImageDraw.Draw(sheet)
    for i,row in enumerate(atlases):
        image=Image.open(source/row['source_path']).convert('RGBA').resize((1152,132),Image.Resampling.NEAREST)
        sheet.paste(image,(4,i*150+16),image); draw.text((6,i*150),Path(row['source_path']).name,fill='#e4dcc9')
    sheet.save(out/'character-atlases.png')

def write_inventory(rows: list[dict], summary: dict) -> None:
    (RAW/'inventory.json').write_text(json.dumps({'summary':summary,'files':rows},ensure_ascii=False,indent=2)+'\n')
    fields = sorted({key for row in rows for key in row})
    with (RAW/'inventory.csv').open('w',newline='',encoding='utf-8') as file:
        writer=csv.DictWriter(file,fieldnames=fields); writer.writeheader();writer.writerows(rows)

def export_runtime(source: Path, rows: list[dict]) -> list[dict]:
    entries=[]
    for row in rows:
        if not row.get('key'):continue
        target=ROOT/'public'/row['runtime_path']
        target.parent.mkdir(parents=True,exist_ok=True)
        data=(source/row['source_path']).read_bytes()
        target.write_bytes(data)
        entry={'key':row['key'],'path':row['runtime_path'],'kind':'spritesheet' if row.get('atlas_frames') else 'image',
               'width':row['width'],'height':row['height'],'sourcePath':row['source_path'],
               'status':row['status'],'use':row['use']}
        if row.get('atlas_frames'):entry.update(frameWidth=32,frameHeight=44,endFrame=11)
        entries.append(entry)
    # Honest human placeholder: a muted red/grey recruit palette, no cultist/monster reuse.
    recruit=source/CHARS/'03_recruit_atlas.png'
    image=Image.open(recruit).convert('RGBA')
    pixels=[]
    source_pixels = image.get_flattened_data() if hasattr(image, 'get_flattened_data') else image.getdata()
    for r,g,b,a in source_pixels:
        if a and r>g*1.15 and g>b*1.08:
            pixels.append((min(255,int(r*.73)),int(g*.62),min(255,int(b*.87)),a))
        else:pixels.append((r,g,b,a))
    image.putdata(pixels)
    destination=ROOT/'public/assets/prologue/characters/bandit-temp.png'
    image.save(destination)
    entries.append({'key':'p-bandit','path':'assets/prologue/characters/bandit-temp.png','kind':'spritesheet',
                    'width':384,'height':44,'frameWidth':32,'frameHeight':44,'endFrame':11,
                    'sourcePath':CHARS+'03_recruit_atlas.png','status':'TEMP',
                    'use':'Human armed road opponent; derived recruit recolour, spear silhouette retained; not cultist'})
    payload=json.dumps(entries,ensure_ascii=False,indent=2)
    manifest='''// Reproduced by python scripts/audit-assets.py --export; curated PNGs only.
export interface PrologueAsset {
  key: string; path: string; kind: 'image' | 'spritesheet'; width: number; height: number;
  frameWidth?: number; frameHeight?: number; endFrame?: number;
  sourcePath: string; status: 'approved' | 'TEMP'; use: string;
}

export const PROLOGUE_ASSETS = '''+payload+''' as const satisfies readonly PrologueAsset[];

export type PrologueAssetKey = typeof PROLOGUE_ASSETS[number]['key'];

declare global {
  interface Window { __NP_EMBEDDED_ASSETS?: Readonly<Record<string, string>> }
}

/** Preserve Vite base paths, including deployments beneath /repository/. */
export function prologueAssetUrl(path: string): string {
  const relative = path.replace(/^\\//, '');
  const embedded = typeof window === 'undefined' ? undefined : window.__NP_EMBEDDED_ASSETS?.[relative];
  if (embedded?.startsWith('data:image/png;base64,')) return embedded;
  return `${import.meta.env?.BASE_URL ?? '/'}${relative}`;
}

/** Small provided atlases: three frames per direction, feet anchor, integer scale 2. */
export const PROLOGUE_DIRECTIONS = { down: 0, up: 3, left: 6, right: 9 } as const;
'''
    (ROOT/'src/prologue/AssetManifest.ts').write_text(manifest)
    return entries

def write_document(rows: list[dict], summary: dict, entries: list[dict]) -> None:
    lines=['# Аудит графики 0.1','',
      'Проверено 2026-11-07. Решение `approved` означает технический допуск в прототип после просмотра; '
      'это не авторское утверждение дизайна, гербов, ролей NPC или нового канона. '
      'Небольшие персонажные атласы остаются техническими эскизами.','',
      '## Источник и безопасность','',
      '`NP_game_assets.zip` хранится неизменным вне `public`: `/workspace/np-v01-input/NP_game_assets.zip`. '
      'Сырые копии находятся только в игнорируемом `tools/asset_inventory_raw/source/`.','',
      f"SHA-256: `{summary['archive_sha256']}`.",
      f"Записей: {summary['entries']}; распакованный размер: {summary['uncompressed_bytes']:,} байт. "
      '241 PNG, 7 GIF, 4 TXT, 1 JSON, 1 MD. Все 248 изображений декодированы полностью; все кадры GIF прочитаны.','',
      'PASS: относительные пути без `..`, обратных слешей и drive-префиксов; symlink/encryption отсутствуют; '
      'нет дубликатов с учётом регистра/Unicode; CRC всех файлов корректен. '
      'Ограничения распаковки: 300 записей, 20 MB на файл, 200 MB суммарно, ratio ≤200. '
      'Каталог `asset_catalog.json`: все 100 ссылок, размеры и декодирование совпали.','',
      '## Воспроизведение','',
      '```sh','python -m pip install Pillow',
      'python scripts/audit-assets.py --source /path/to/NP_game_assets.zip --export','```','',
      'Аудит сначала проверяет весь ZIP, потом безопасно извлекает; изменённые локальные исходники не перезаписывает. '
      'Он создаёт `tools/asset_inventory_raw/inventory.json`, `inventory.csv`, четыре листа окружения и лист атласов '
      'в `tools/asset_inventory_raw/contacts/`. JSON/CSV содержат SHA-256, CRC, alpha extrema, '
      'число прозрачных/полупрозрачных пикселей и bounding box каждого кадра атласа. '
      'Флаг `--export` воспроизводит только отобранные PNG, AssetManifest и этот отчёт.','',
      '## Визуальный просмотр и масштаб','',
      'Просмотрены все 100 отдельных environment PNG и все 9 малых атласов через контактные листы. '
      'Малые атласы имеют настоящую прозрачность, ровные ячейки 32×44 и читаемые ноги; '
      'направления подтверждены визуально: вниз 0–2, вверх 3–5, влево 6–8, вправо 9–11. '
      'Прототип использует масштаб персонажей 2× с nearest filtering, anchor у ног. '
      'Terrain оставлен 48×48 и повторяется без растяжения. Остальные PNG скопированы байт-в-байт; '
      'объекты выводятся целым масштабом, их физический footprint задан картой отдельно.','',
      '`p-rack`, `p-desk`, `p-bench`, `p-bookshelf` просмотрены, но сейчас **OPTIONAL_UNUSED**: '
      'фронтальный ракурс и размеры плохо соответствуют плоским прямоугольникам размещения. '
      'Renderer использует для стоек, столов, скамей и полок явные `ART_PLACEHOLDER` схемы сверху. '
      'Эти четыре PNG оставлены в небольшом curated-пакете как опциональные, не выдаются за показанные объекты.','',
      'Большие PNG 1448×1086 и GIF — иллюстрации на карточках: rejected для runtime. '
      '105 файлов previews, референсные сцены и коллажи не грузятся. Изометричные/тяжёлые архитектурные '
      'картинки не выбраны; стены задаются плоской геометрией. Концепты кольца, кулона, договора, '
      'культиста, магической брони и стража исключены.','',
      '## Временные решения анимации','',
      'Источник предоставляет walk, а не полный боевой набор. Idle использует центральный кадр направления; '
      'attack/hurt/dodge/interact выполняются временными процедурными pose/offset/tint/weapon слоями renderer. '
      'Это `ART_PLACEHOLDER`, не полноценный рисованный combat atlas. '
      'Дорожный человек-противник `p-bandit` — `TEMP`: перекрашенный рекрут, без капюшона культиста, '
      'со старым силуэтом копья. Оригинал рекрута сохранён; производная воспроизводится скриптом. '
      'Названия нейтральных NPC и мебельные роли — рабочая постановка, не новый канон.','',
      '## Runtime manifest','',
      '`src/prologue/AssetManifest.ts`: curated list; пути учитывают `import.meta.env.BASE_URL`. '
      '`AssetLoader.ts` грузит только эти записи и отклоняет Promise при ошибке файла. '
      'Портативная сборка встраивает именно этот список в `window.__NP_EMBEDDED_ASSETS` '
      'как PNG data URI; обычная Vite-сборка сохраняет URL с BASE_URL. '
      'File/decode QA подтверждён ниже; проверка всей сцены браузером фиксируется отдельно в QA_REPORT.','',
      '| Key | Runtime path | Pixels | Status | Use |','|---|---|---|---|---|']
    for e in entries:
        lines.append(f"| `{e['key']}` | `{e['path']}` | {e['width']}×{e['height']} | {e['status']} | {e['use']} |")
    lines += ['', '## Полный реестр исходного ZIP', '',
       'Каждая строка ниже относится к оригиналу; `—` означает, что он не копируется в runtime. '
       'Alpha: наличие канала / min..max; frames — файловые кадры (для атласов отдельно указаны 12 ячеек). '
       'CRC/decode означает техническую проверку; визуальный допуск указан только у выбранных PNG.','',
       '| Source path | Bytes | Resolution / format | Alpha | Frames | Status | Runtime → use / QA |',
       '|---|---:|---|---|---|---|---|']
    for r in rows:
        dimensions=f"{r.get('width','—')}×{r.get('height','—')} {r.get('format','text')}"
        alpha=f"{r.get('alpha_channel','—')} {r.get('alpha_min','')}..{r.get('alpha_max','')}"
        frames=str(r.get('frames','—'))+(' / atlas12' if r.get('atlas_frames') else '')
        runtime=f"`{r['runtime_path']}` → {r['use']}" if r['runtime_path'] else '—'
        lines.append(f"| `{r['source_path']}` | {r['size_bytes']} | {dimensions} | {alpha} | {frames} | {r['status']} | {runtime}; {r['reason']}; {r['QA_status']} |")
    (ROOT/'docs/ASSET_AUDIT.md').write_text('\n'.join(lines)+'\n')

def main() -> None:
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source',type=Path,default=Path('/workspace/np-v01-input/NP_game_assets.zip'))
    parser.add_argument('--export',action='store_true',help='Reproduce curated runtime PNGs, TS manifest, and audit document')
    args=parser.parse_args()
    before=digest(args.source.read_bytes())
    with zipfile.ZipFile(args.source) as archive:
        infos=checked_infos(archive)
        source=extract(archive,infos)
        rows=[]
        for item in infos:
            if item.is_dir():continue
            data=archive.read(item); path=item.filename
            status,reason=default_status(path)
            row={'source_path':path,'size_bytes':len(data),'compressed_bytes':item.compress_size,
                 'sha256':digest(data),'crc32':f'{item.CRC:08x}','status':status,'reason':reason,
                 'runtime_path':'','use':'','QA_status':'CRC PASS'}
            if PurePosixPath(path).suffix.lower() in ['.png','.gif']:
                row.update(image_info(data)); row['QA_status']='CRC + complete Pillow decode PASS'
            if path in SELECTION: row.update(SELECTION[path])
            rows.append(row)
    lookup={r['source_path']:r for r in rows}
    catalog=json.loads((source/ENV/'08_guides/asset_catalog.json').read_text())
    catalog_errors=[]
    for asset in catalog['assets']:
        if PurePosixPath(asset['path']).is_absolute() or '..' in PurePosixPath(asset['path']).parts:
            raise ValueError('Unsafe catalog path')
        path=ENV+asset['path'];r=lookup.get(path)
        if not r or not r.get('decoded'):
            catalog_errors.append('missing/undecodable '+path)
        elif asset.get('dimensions') != [r['width'],r['height']]:
            catalog_errors.append('dimension mismatch '+path)
    if catalog_errors:raise ValueError(catalog_errors)
    if len(catalog['assets'])!=100:raise ValueError('Expected exactly 100 catalog environment objects')
    summary={'archive_sha256':before,'entries':len(infos),'uncompressed_bytes':sum(i.file_size for i in infos),
             'compressed_bytes':sum(i.compress_size for i in infos),'extensions':dict(Counter(PurePosixPath(i.filename).suffix.lower() for i in infos)),
             'path_checks':'PASS','symlink_check':'PASS','duplicates_case_unicode':'PASS','size_ratio_limits':'PASS',
             'CRC':'PASS','catalog_entries':len(catalog['assets']),'catalog_path_decode_dimensions':'PASS',
             'images_decoded':sum(bool(r.get('decoded')) for r in rows)}
    write_inventory(rows,summary)
    contacts(rows,source)
    if args.export:
        entries=export_runtime(source,rows)
        write_document(rows,summary,entries)
        print('Runtime assets exported:',len(entries))
    if digest(args.source.read_bytes())!=before:raise ValueError('Original ZIP changed')
    print(json.dumps(summary,ensure_ascii=False,indent=2))
    print('Inventory:',RAW/'inventory.json',RAW/'inventory.csv')

if __name__=='__main__':main()
