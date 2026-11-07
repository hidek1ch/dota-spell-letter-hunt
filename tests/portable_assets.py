"""After npm run portable: load the standalone HTML offline and decode all embedded PNGs."""
import json
import os
import re
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
entry = root / 'release/START_GAME.html'
html = entry.read_text()
manifest_source = (root / 'src/prologue/AssetManifest.ts').read_text()
manifest = json.loads(re.search(r'export const PROLOGUE_ASSETS = (\[[\s\S]*?\]) as const', manifest_source).group(1))
assert html.index('window.__NP_EMBEDDED_ASSETS=') < html.index('<script type="module">')
assert '<script type="module" crossorigin src=' not in html

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM', '/usr/bin/chromium'),
                               headless=True, args=['--no-sandbox', '--disable-dev-shm-usage'])
    context = browser.new_context(viewport={'width':1280,'height':720}, offline=True)
    page = context.new_page()
    errors, network = [], []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('console', lambda message: errors.append(message.text) if message.type == 'error' else None)
    page.on('request', lambda request: network.append(request.url) if request.url.startswith(('http:', 'https:')) and not request.url.startswith('http://portable.invalid/') else None)
    direct_file = True
    try:
        page.goto(entry.as_uri() + '?test=1', wait_until='load')
    except Exception as error:
        if 'ERR_BLOCKED_BY_ADMINISTRATOR' not in str(error):
            raise
        direct_file = False
        context.route('http://portable.invalid/**', lambda route: route.fulfill(status=200, content_type='text/html; charset=utf-8', body=html))
        page.goto('http://portable.invalid/?test=1', wait_until='load')
    results = page.evaluate('''async () => {
      const entries = Object.entries(window.__NP_EMBEDDED_ASSETS || {});
      return await Promise.all(entries.map(async ([path, url]) => {
        if (!url.startsWith('data:image/png;base64,')) throw new Error('Not a PNG data URI: ' + path);
        const image = new Image(); image.src = url; await image.decode();
        return {path, width:image.naturalWidth, height:image.naturalHeight};
      }));
    }''')
    expected = {asset['path']:(asset['width'],asset['height']) for asset in manifest}
    actual = {item['path']:(item['width'],item['height']) for item in results}
    assert actual == expected, (actual, expected)
    page.locator('canvas').wait_for(state='visible')
    start = page.get_by_role('button', name='Новая игра', exact=True)
    start.wait_for(state='visible')
    start.click()
    page.wait_for_function("window.__prologue && window.__prologue.snapshot().state.location === 'PrologueCourtyard' && window.__prologue.snapshot().mode === 'exploration'")
    before = page.evaluate('window.__prologue.snapshot().player.y')
    page.keyboard.down('KeyW')
    page.evaluate('window.__prologue.advance(24)')
    page.keyboard.up('KeyW')
    assert page.evaluate('window.__prologue.snapshot().player.y') < before - 20, 'Offline new game allows real movement'
    assert not errors, errors
    assert not network, network
    (root / 'artifacts').mkdir(exist_ok=True)
    page.screenshot(path=str(root / 'artifacts/portable-prologue-assets.png'))
    mode = 'file://' if direct_file else 'exact standalone HTML served from memory; file:// blocked by managed policy'
    print(f'PASS: {len(results)} embedded PNGs decoded with correct dimensions; offline new game + movement, no external requests or runtime exceptions; {mode}.')
    browser.close()
