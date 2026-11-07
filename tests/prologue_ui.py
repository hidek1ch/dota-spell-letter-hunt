"""Real prologue UI and mobile-emulation smoke; no progression cheats.

Build and serve the game, then run:
  SEAL_URL=http://127.0.0.1:4180/dota-spell-letter-hunt python3 tests/prologue_ui.py
Requires Python Playwright and Chromium (override CHROMIUM if necessary).
Screenshots: artifacts/prologue-ui/ (ignored by git).
An optional, unmodified earned save from prologue_smoke.py checks armour toggling.
Set SEAL_ARMOR_SAVE to its JSON export; absent fixtures are reported as skipped.
"""
import json
import os
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from playwright.sync_api import sync_playwright

parts = urlsplit(os.environ.get('SEAL_URL', 'http://127.0.0.1:4180/dota-spell-letter-hunt/'))
query = dict(parse_qsl(parts.query))
query['test'] = '1'
URL = urlunsplit((parts.scheme, parts.netloc, parts.path, urlencode(query), parts.fragment))
CHROMIUM = os.environ.get('CHROMIUM', '/usr/bin/chromium')
OUT = Path('artifacts/prologue-ui')
ARMOR_SAVE = Path(os.environ.get('SEAL_ARMOR_SAVE', 'artifacts/prologue/earned-before-clues.json'))


def snapshot(page):
    return page.evaluate('window.__prologue.snapshot()')


def ready(page):
    page.wait_for_function('''window.__prologue && !window.__prologue.snapshot().transition
      && window.__prologue.snapshot().mode !== 'transition' ''')


def press(page, key):
    page.keyboard.press(key)
    # Let one rendered frame finish before sending the next discrete action.
    page.wait_for_timeout(100)


def screenshot(page, name):
    page.screenshot(path=str(OUT / f'{name}.png'))


def check_armor_fixture(browser, attach):
    if not ARMOR_SAVE.exists():
        return 'SKIPPED: no earned save fixture available'
    slots = json.loads(ARMOR_SAVE.read_text())
    if not isinstance(slots.get('main'), str):
        return 'SKIPPED: fixture is not an earned slot export'
    context = browser.new_context(viewport={'width': 1280, 'height': 720})
    page = context.new_page()
    attach(page)
    page.goto(URL)
    # Restore byte-for-byte exports through normal localStorage + Continue.
    # No position, item, health or quest fields are edited.
    page.evaluate('''slots => {
      localStorage.setItem('np.prologue.save.v1', slots.main);
      if (slots.backup) localStorage.setItem('np.prologue.save.v1.backup', slots.backup);
    }''', slots)
    page.reload()
    page.get_by_role('button', name='Продолжить', exact=True).click()
    ready(page)
    before = snapshot(page)['state']
    assert 'training-armor' in before['inventory'], 'Earned fixture must actually contain armour'
    press(page, 'i')
    if before['equipped']['armor']:
        page.get_by_role('button', name='Снять', exact=True).click()
        assert snapshot(page)['state']['equipped']['armor'] is None
    page.get_by_role('button', name='Надеть', exact=True).click()
    assert snapshot(page)['state']['equipped']['armor'] == 'training-armor'
    assert snapshot(page)['state']['inventory'].count('training-armor') == 1
    screenshot(page, 'armor-equipped-from-earned-save')
    page.get_by_role('button', name='Снять', exact=True).click()
    assert snapshot(page)['state']['equipped']['armor'] is None
    context.close()
    return 'PASS: actual earned save, normal Continue, equip/unequip without duplication'


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=CHROMIUM, headless=True, args=['--no-sandbox'])
        errors, bad_responses = [], []

        def attach(page):
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.on('response', lambda response: bad_responses.append(f'{response.status} {response.url}')
                    if response.status >= 400 else None)

        context = browser.new_context(viewport={'width': 1280, 'height': 720})
        page = context.new_page()
        attach(page)
        page.goto(URL)
        page.get_by_role('button', name='Новая игра', exact=True).wait_for()
        assert page.get_by_role('button', name='Продолжить', exact=True).is_disabled()
        screenshot(page, 'menu-1280')
        page.get_by_role('button', name='Новая игра', exact=True).click()
        ready(page)
        initial = snapshot(page)
        page.keyboard.down('d')
        page.wait_for_function('window.__prologue.snapshot().player.x > 1020')
        page.keyboard.up('d')
        assert snapshot(page)['player']['x'] > initial['player']['x'] + 50

        press(page, 'm')
        page.get_by_role('dialog', name='Карта', exact=True).wait_for()
        paused = snapshot(page)
        page.keyboard.down('w')
        page.wait_for_timeout(250)
        page.keyboard.up('w')
        press(page, 'j')
        assert snapshot(page)['player']['x'] == paused['player']['x']
        assert snapshot(page)['player']['y'] == paused['player']['y']
        screenshot(page, 'map-1280')
        press(page, 'm')
        page.get_by_role('button', name='Инвентарь', exact=True).click()
        page.get_by_role('dialog', name='Снаряжение', exact=True).wait_for()
        assert page.get_by_text('Учебный меч', exact=True).is_visible()
        press(page, 'i')
        press(page, 'Tab')
        page.get_by_role('dialog', name='Журнал', exact=True).wait_for()
        assert page.get_by_text('Утренний двор', exact=True).is_visible()
        press(page, 'Tab')
        page.get_by_role('button', name='Управление и настройки', exact=True).click()
        assert page.get_by_text('Удерживать Shift / K', exact=True).is_visible()
        page.locator('[data-pref=volume]').evaluate("el => {el.value='31';el.dispatchEvent(new Event('input'))}")
        page.locator('[data-pref=muted]').check()
        press(page, 'Escape')
        press(page, 'Escape')
        page.get_by_role('dialog', name='Пауза', exact=True).wait_for()
        saved = snapshot(page)
        page.get_by_role('button', name='Настройки', exact=True).click()
        page.get_by_role('button', name='Готово', exact=True).click()
        page.get_by_role('dialog', name='Пауза', exact=True).wait_for()
        press(page, 'Escape')
        page.reload()
        assert page.get_by_role('button', name='Продолжить', exact=True).is_enabled()
        page.get_by_role('button', name='Продолжить', exact=True).click()
        ready(page)
        restored = snapshot(page)
        assert abs(saved['state']['position']['x'] - restored['player']['x']) < 1
        assert abs(saved['state']['position']['y'] - restored['player']['y']) < 1
        page.get_by_role('button', name='Управление и настройки', exact=True).click()
        assert page.locator('[data-pref=volume]').input_value() == '31'
        assert page.locator('[data-pref=muted]').is_checked()
        press(page, 'Escape')
        screenshot(page, 'game-1280')
        page.set_viewport_size({'width': 1920, 'height': 1080})
        press(page, 'm')
        screenshot(page, 'map-1920')
        press(page, 'm')
        screenshot(page, 'game-1920')
        press(page, 'Escape')
        page.get_by_role('button', name='Выход в меню', exact=True).click()
        page.get_by_role('button', name='Новая игра', exact=True).click()
        page.get_by_role('button', name='Нет, вернуться', exact=True).click()
        assert page.get_by_role('button', name='Продолжить', exact=True).is_enabled()
        page.get_by_role('button', name='Новая игра', exact=True).click()
        page.get_by_role('button', name='Да, новая игра', exact=True).click()
        ready(page)
        assert snapshot(page)['player']['x'] == 960 and snapshot(page)['player']['y'] == 640
        assert not snapshot(page)['state']['training']['started']
        assert page.evaluate("JSON.parse(localStorage.getItem('np:preferences:v1')).volume === .31")

        mobile = browser.new_context(viewport={'width': 844, 'height': 390}, has_touch=True, is_mobile=True)
        mobile_page = mobile.new_page()
        attach(mobile_page)
        mobile_page.goto(URL)
        mobile_page.get_by_role('button', name='Новая игра', exact=True).tap()
        ready(mobile_page)
        mobile_initial = snapshot(mobile_page)
        client = mobile.new_cdp_session(mobile_page)
        bounds = mobile_page.locator('.story-stick').bounding_box()
        center_x, center_y = bounds['x'] + bounds['width'] / 2, bounds['y'] + bounds['height'] / 2
        client.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': center_x, 'y': center_y, 'id': 1}]})
        client.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': center_x + bounds['width'] * .32, 'y': center_y, 'id': 1}]})
        mobile_page.wait_for_function('window.__prologue.snapshot().player.x > 1045', timeout=10000)
        client.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
        assert snapshot(mobile_page)['player']['x'] > mobile_initial['player']['x'] + 60
        mobile_page.get_by_role('button', name='Карта', exact=True).tap()
        screenshot(mobile_page, 'map-landscape')
        mobile_page.get_by_role('button', name='Закрыть', exact=True).tap()
        screenshot(mobile_page, 'game-landscape')
        mobile_page.locator('[data-action=interact]').tap()
        mobile_page.get_by_role('dialog', name='Диалог', exact=True).wait_for()
        screenshot(mobile_page, 'dialogue-landscape')
        first_line = mobile_page.locator('.story-dialogue-line').inner_text()
        mobile_page.get_by_role('button', name='Далее', exact=True).tap()
        assert mobile_page.locator('.story-dialogue-line').inner_text() != first_line
        mobile_page.set_viewport_size({'width': 390, 'height': 844})
        screenshot(mobile_page, 'dialogue-portrait')
        panel = mobile_page.locator('.story-panel').bounding_box()
        assert panel['x'] >= 0 and panel['y'] >= 0 and panel['x'] + panel['width'] <= 391 and panel['y'] + panel['height'] <= 845

        portrait = browser.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True)
        portrait_page = portrait.new_page()
        attach(portrait_page)
        portrait_page.goto(URL)
        portrait_page.get_by_role('button', name='Новая игра', exact=True).wait_for()
        screenshot(portrait_page, 'menu-portrait')
        portrait_page.get_by_role('button', name='Новая игра', exact=True).tap()
        ready(portrait_page)
        tools = portrait_page.locator('.story-hud-tools').bounding_box()
        canvas = portrait_page.locator('canvas').bounding_box()
        assert tools['y'] + tools['height'] <= canvas['y'], 'Portrait toolbar must not cover the hero'
        screenshot(portrait_page, 'game-portrait')
        portrait_page.get_by_role('button', name='Управление и настройки', exact=True).tap()
        screenshot(portrait_page, 'settings-portrait')
        panel = portrait_page.locator('.story-panel').bounding_box()
        assert panel['y'] >= 0 and panel['y'] + panel['height'] <= 845
        armor = check_armor_fixture(browser, attach)
        assert not errors, errors
        assert not bad_responses, bad_responses
        print(json.dumps({'result': 'PASS', 'actualGame': True,
            'viewports': ['1280x720', '1920x1080', '844x390 Chromium mobile emulation', '390x844 Chromium mobile emulation'],
            'desktop': ['new game', 'WASD move', 'map pauses input', 'inventory GUI button', 'journal Tab', 'help GUI button',
                        'volume/mute persist', 'pause/settings/back', 'F5/Continue restores position', 'new-game confirm/cancel/reset keeps preferences'],
            'mobile': ['real CDP joystick movement', 'touch map button', 'touch E opens NPC dialogue', 'touch advances dialogue',
                       'portrait modal bounds and toolbar above canvas'],
            'armorToggle': armor, 'screenshots': str(OUT), 'runtimeErrors': errors, 'httpErrors': bad_responses}, ensure_ascii=False))
        browser.close()


if __name__ == '__main__':
    main()
