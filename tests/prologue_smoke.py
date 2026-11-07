"""Playable prologue E2E: real UI/keyboard actions; no teleport or quest fixtures.

Build and serve the app, then:
  SEAL_URL=http://127.0.0.1:4180/dota-spell-letter-hunt python3 tests/prologue_smoke.py
Requires Python Playwright and Chromium. Test-only snapshot/step hooks observe the
world and advance time; all movement, combat and progression use ordinary inputs.
"""
import heapq
import json
import math
import os
from pathlib import Path

from playwright.sync_api import sync_playwright


URL = os.environ.get('SEAL_URL', 'http://127.0.0.1:4180/dota-spell-letter-hunt').rstrip('/')
ARTIFACTS = Path('artifacts/prologue')
GRID = 24
SPEED = 190


def distance(a, b):
    return math.hypot(a['x'] - b['x'], a['y'] - b['y'])


def rect_distance(point, rect):
    return math.hypot(max(rect['x'] - point['x'], 0, point['x'] - rect['x'] - rect['width']),
                      max(rect['y'] - point['y'], 0, point['y'] - rect['y'] - rect['height']))


def target_distance(point, target):
    # Doors are top-left rectangles. NPCs also carry width/height, but their x/y
    # denote the centre/footpoint and must remain point interactions.
    return rect_distance(point, target) if 'targetSpawn' in target else distance(point, target)


class Playthrough:
    def __init__(self, page):
        self.page = page
        self.grids = {}

    def snapshot(self):
        return self.page.evaluate('window.__prologue.snapshot()')

    def advance(self, seconds):
        self.page.evaluate('(frames) => window.__prologue.advance(frames, 1/60)', max(1, math.ceil(seconds * 60)))

    def screenshot(self, name):
        self.page.screenshot(path=str(ARTIFACTS / (name + '.png')))

    def export_slot(self, name):
        slots = self.page.evaluate("({main:localStorage.getItem('np.prologue.save.v1'),backup:localStorage.getItem('np.prologue.save.v1.backup')})")
        assert slots['main'], 'An actual earned save should exist'
        (ARTIFACTS / (name + '.json')).write_text(json.dumps(slots, ensure_ascii=False, indent=2))
        return slots

    def restore_earned_slot(self, path):
        """Regression fixture: restore byte-for-byte slots previously earned by
        this UI playthrough; never synthesize positions or narrative flags."""
        slots = json.loads(path.read_text())
        if self.page.evaluate('typeof window.__prologue !== "undefined"'):
            # Leave the live scene before replacing storage: its pagehide handler
            # correctly persists live state and would otherwise overwrite a fixture.
            self.press('Escape')
            self.page.get_by_role('button', name='Выход в меню', exact=True).click()
            self.page.get_by_role('button', name='Новая игра', exact=True).wait_for(state='visible')
        self.page.evaluate('''slots => {
          localStorage.setItem('np.prologue.save.v1',slots.main);
          if(slots.backup) localStorage.setItem('np.prologue.save.v1.backup',slots.backup);
          else localStorage.removeItem('np.prologue.save.v1.backup');
        }''', slots)
        self.page.reload(wait_until='networkidle')
        self.page.get_by_role('button', name='Продолжить', exact=True).click()
        self.wait_location(json.loads(slots['main'])['state']['location'])

    def press(self, key, seconds=.04):
        self.page.keyboard.press(key)
        self.advance(seconds)

    def state(self):
        return self.snapshot()['state']

    def player(self):
        return self.snapshot()['player']

    def wait_location(self, location):
        self.page.wait_for_function('''id => window.__prologue?.snapshot().state.location === id
          && window.__prologue.snapshot().mode === 'exploration'
          && !window.__prologue.snapshot().transition''', arg=location)
        return self.snapshot()

    def aim(self, target):
        snapshot = self.snapshot()
        camera = snapshot.get('camera', {})
        x = camera.get('x', camera.get('scrollX', max(0, min(snapshot['map']['width'] - 960, snapshot['player']['x'] - 480))))
        y = camera.get('y', camera.get('scrollY', max(0, min(snapshot['map']['height'] - 640, snapshot['player']['y'] - 320))))
        bounds = self.page.locator('#game canvas').bounding_box()
        assert bounds
        self.page.mouse.move(bounds['x'] + (target['x'] - x) / 960 * bounds['width'],
                             bounds['y'] + (target['y'] - y) / 640 * bounds['height'])

    def walk_axis(self, axis, target):
        """Real held keys; release in the deterministic step's JS task to avoid
        movement depending on the Chromium protocol's round-trip latency."""
        for _ in range(3):
            delta = target - self.player()[axis]
            if abs(delta) < 4:
                return
            key = {'x': ('ArrowLeft', 'ArrowRight'), 'y': ('ArrowUp', 'ArrowDown')}[axis][delta > 0]
            self.page.keyboard.down(key)
            self.page.evaluate('''({axis,target,key,direction,speed}) => {
              const difference = target - window.__prologue.snapshot().player[axis];
              if (Math.sign(difference) === direction) window.__prologue.advance(Math.ceil(Math.abs(difference)/speed*60),1/60);
              window.dispatchEvent(new KeyboardEvent('keyup',{code:key,bubbles:true}));
            }''', {'axis': axis, 'target': target, 'key': key, 'direction': 1 if delta > 0 else -1, 'speed': SPEED})
            self.page.keyboard.up(key)
        assert abs(target - self.player()[axis]) < 8, ('movement blocked', axis, target, self.snapshot())

    def grid(self):
        world = self.snapshot()['map']
        key = world['id']
        if key in self.grids:
            return self.grids[key]
        solids = list(world['walls']) + [p for p in world['props'] if p.get('solid')]
        solids += [{'x': n['x'] - n.get('width', 30) / 2, 'y': n['y'] - n.get('height', 28) / 2,
                    'width': n.get('width', 30), 'height': n.get('height', 28)} for n in world['npcs']]
        columns = int((world['width'] - 24) // GRID) + 1
        rows = int((world['height'] - 24) // GRID) + 1
        free = set()
        for y in range(rows):
            for x in range(columns):
                point = {'x': 12 + x * GRID, 'y': 12 + y * GRID}
                if all(rect_distance(point, solid) >= 14 for solid in solids):
                    free.add((x, y))
        self.grids[key] = (free, columns, rows)
        return self.grids[key]

    def path(self, target, radius):
        free, _, _ = self.grid()
        player = self.player()
        world_point = lambda cell: {'x': 12 + cell[0] * GRID, 'y': 12 + cell[1] * GRID}
        start = min(free, key=lambda cell: distance(world_point(cell), player))
        remaining = lambda cell: target_distance(world_point(cell), target)
        frontier = [(remaining(start), 0, start)]
        costs, previous = {start: 0}, {}
        finish = None
        while frontier:
            _, cost, node = heapq.heappop(frontier)
            if cost != costs[node]:
                continue
            if remaining(node) <= radius:
                finish = node
                break
            for neighbor in [(node[0]-1, node[1]), (node[0]+1, node[1]), (node[0], node[1]-1), (node[0], node[1]+1)]:
                if neighbor not in free:
                    continue
                next_cost = cost + GRID
                if next_cost >= costs.get(neighbor, math.inf):
                    continue
                previous[neighbor] = node
                costs[neighbor] = next_cost
                heapq.heappush(frontier, (next_cost + max(0, remaining(neighbor) - radius), next_cost, neighbor))
        assert finish is not None, ('no walkable path', target, self.snapshot())
        result = [finish]
        while result[-1] in previous:
            result.append(previous[result[-1]])
        result.reverse()
        # Compress straight runs without replacing pathfinding with teleportation.
        compressed = []
        for index, node in enumerate(result):
            if index == 0 or index == len(result)-1:
                compressed.append(node)
            else:
                before, after = result[index-1], result[index+1]
                if (node[0]-before[0], node[1]-before[1]) != (after[0]-node[0], after[1]-node[1]):
                    compressed.append(node)
        return [world_point(cell) for cell in compressed]

    def approach(self, target, radius=56):
        if target_distance(self.player(), target) <= radius:
            return
        for waypoint in self.path(target, radius):
            self.walk_axis('x', waypoint['x'])
            self.walk_axis('y', waypoint['y'])
        actual = target_distance(self.player(), target)
        assert actual <= radius + 8, ('target not reached', target, self.snapshot())

    def finish_dialogue(self):
        for _ in range(12):
            button = self.page.locator('.story-dialogue [data-ui="next"]')
            if not button.is_visible():
                return
            button.click()
            self.advance(.02)
        raise AssertionError('Dialogue did not end')

    def talk(self, role):
        npc = next(item for item in self.snapshot()['map']['npcs'] if item['role'] == role)
        self.approach(npc)
        self.press('KeyE')
        self.page.locator('.story-dialogue-line').wait_for(state='visible')
        self.finish_dialogue()

    def door(self, target):
        door = next(item for item in self.snapshot()['map']['doors'] if item['target'] == target)
        self.approach(door, 30)
        # Standing by a door alone must never change scenes.
        self.advance(.2)
        assert self.state()['location'] != target
        self.press('KeyE')
        self.wait_location(target)

    def inspect(self, identifier, collection='clues'):
        item = next(item for item in self.snapshot()['map'][collection] if item['id'] == identifier)
        self.approach(item)
        self.press('KeyE')
        self.finish_dialogue()

    def combat(self):
        return self.snapshot().get('combat') or {}

    def enemies(self):
        combat = self.combat()
        return [actor for actor in combat.get('actors', combat.get('enemies', [])) if actor.get('kind') != 'hero' and actor['hp'] > 0]

    def train(self):
        self.talk('mentor')
        assert self.snapshot()['mode'] == 'training', self.snapshot()
        self.page.keyboard.down('ShiftLeft')
        for _ in range(35):
            enemies = self.enemies()
            self.aim(enemies[0])
            self.advance(.3)
            if self.combat().get('lesson', {}).get('blocks', 0) >= 2:
                break
        self.page.keyboard.up('ShiftLeft')
        assert self.combat()['lesson']['blocks'] >= 2, self.snapshot()
        for _ in range(10):
            self.aim(self.enemies()[0])
            self.press('KeyJ', .5)
            if self.combat().get('lesson', {}).get('hits', 0) >= 3:
                break
        assert self.combat()['lesson']['hits'] >= 3, self.snapshot()
        self.press('Space', .9)
        self.press('Space', 1)
        self.advance(4)
        self.page.get_by_role('button', name='Пропустить воспоминание').wait_for(state='visible')
        self.screenshot('02-training-memory')
        self.page.get_by_role('button', name='Пропустить воспоминание').click()
        self.page.get_by_role('button', name='Подняться', exact=True).click()
        assert self.state()['training']['risen'] and self.state()['flags']['trainingComplete'], self.snapshot()
        assert not self.state()['flags']['heroKnowsDragon']

    def fight_bandits(self):
        # Follow an ordinary path towards the camp until the encounter activates.
        encounter = self.snapshot()['map']['encounter']
        if self.snapshot()['mode'] != 'combat':
            self.approach({'x': encounter['x'], 'y': encounter['y'] - 210}, 35)
        assert self.snapshot()['mode'] == 'combat', self.snapshot()
        self.screenshot('07-road-combat')
        # Keep observation and input in one browser task so protocol latency does
        # not make a telegraph expire between reading it and pressing a key.
        # This sends the same DOM key/pointer events as the real input adapter;
        # it never calls damage(), changes actor fields, or advances quest flags.
        result = self.page.evaluate('''() => {
          const held = new Set();
          const key = (code, down) => {
            if (down === held.has(code)) return;
            document.body.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', {code,bubbles:true}));
            if (down) held.add(code); else held.delete(code);
          };
          const press = code => { key(code,true);key(code,false); };
          const dist = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
          let nextSword = 0;
          for (let frame=0; frame<3600; frame++) {
            const s = window.__prologue.snapshot();
            if (s.state.flags.banditsDefeated || s.mode === 'defeat') break;
            const p=s.player, enemies=s.combat.actors.filter(a=>a.kind!=='hero' && a.hp>0);
            if (!enemies.length) {window.__prologue.advance(1,1/60);continue;}
            enemies.sort((a,b)=>dist(a,p)-dist(b,p));
            const target=enemies[0], near=enemies.filter(a=>dist(a,p)<100);
            const danger=near.find(a=>a.state==='Attack'||a.state==='Telegraph' && a.attackWindup-a.stateTime<.24);
            const aim=danger??target;
            let mx=0,my=0;
            if (dist(p,target)>62) { mx=Math.sign(target.x-p.x);my=Math.sign(target.y-p.y); }
            let dodge=false;
            if (danger && p.dodgeCooldown<=0 && p.state!=='Dodge' && p.state!=='Hurt') {
              mx=-Math.sign(danger.y-p.y);my=Math.sign(danger.x-p.x);dodge=true;
            }
            key('ArrowLeft',mx<0);key('ArrowRight',mx>0);key('ArrowUp',my<0);key('ArrowDown',my>0);
            const canvas=document.querySelector('#game canvas'), box=canvas.getBoundingClientRect();
            canvas.dispatchEvent(new PointerEvent('pointermove',{pointerType:'mouse',clientX:box.x+(aim.x-s.camera.x)/960*box.width,clientY:box.y+(aim.y-s.camera.y)/640*box.height,bubbles:true}));
            key('ShiftLeft',!!danger && !dodge);
            if (dodge) press('Space');
            const now=frame/60;
            if (!danger && dist(p,target)<80 && now>=nextSword && p.state!=='Dodge' && p.state!=='Hurt') {
              press('KeyJ');nextSword=now+.46;
            }
            window.__prologue.advance(1,1/60);
          }
          for(const code of [...held])key(code,false);
          return window.__prologue.snapshot();
        }''')
        assert result['mode'] != 'defeat', ('Combat inputs lost a real fight', result['combat'])
        assert self.state()['flags']['banditsDefeated'], self.snapshot()


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=os.environ.get('CHROMIUM', '/usr/bin/chromium'),
                                         headless=True, args=['--no-sandbox', '--disable-dev-shm-usage'])
    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    context = browser.new_context(viewport={'width': 1280, 'height': 720})
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('console', lambda message: errors.append(message.text) if message.type == 'error' else None)
    page.on('response', lambda response: errors.append('HTTP ' + str(response.status) + ': ' + response.url) if response.status >= 400 else None)
    game = Playthrough(page)
    try:
        page.goto(URL + '/?test=1', wait_until='networkidle')
        if os.environ.get('PROLOGUE_REGRESSIONS_ONLY') == '1':
            page.get_by_role('button', name='Настройки', exact=True).click()
            page.locator('.story-mute input').check()
            page.get_by_role('button', name='Готово', exact=True).click()
            game.restore_earned_slot(ARTIFACTS / 'earned-after-resolution.json')
            final_inventory = list(game.state()['inventory'])
            saved_preferences = page.evaluate("localStorage.getItem('np:preferences:v1')")
            print('FIXTURE: restored byte-for-byte save earned by the full UI route; running independent regressions.', flush=True)
        else:
            assert page.get_by_role('button', name='Продолжить', exact=True).is_disabled()
            game.screenshot('01-menu')
            page.get_by_role('button', name='Настройки', exact=True).click()
            page.locator('.story-mute input').check()
            page.get_by_role('button', name='Готово', exact=True).click()
            saved_preferences = page.evaluate("localStorage.getItem('np:preferences:v1')")
            page.get_by_role('button', name='Новая игра', exact=True).click()
            game.wait_location('PrologueCourtyard')
            assert not game.state()['flags']['firstAwakeningSeen']
            game.train()
            print('PASS: new game → real hits/blocks/dodges → scripted defeat → skippable personal memory → rise.', flush=True)

            game.door('PrologueHall')
            game.talk('father')
            game.talk('heir')
            assert game.state()['flags']['fatherIntroSeen'] and game.state()['flags']['rivalMet']
            game.screenshot('03-hall')
            game.door('PrologueGuardroom')
            game.inspect('castle-map', 'objects')
            assert game.state()['flags']['castleMapUnlocked']
            game.talk('scribe')
            if not game.state()['flags']['wagonQuestActive']:
                game.talk('scribe')
            assert game.state()['flags']['wagonQuestActive'], game.snapshot()
            game.door('PrologueArmory')
            game.talk('armorer')
            assert game.state()['equipped']['armor'] == 'training-armor'
            for key, label in [('KeyI', 'Снаряжение'), ('Tab', 'Журнал'), ('KeyM', 'Карта')]:
                game.press(key)
                page.get_by_role('dialog', name=label, exact=True).wait_for(state='visible')
                before = game.player()
                game.advance(.5)
                assert distance(before, game.player()) < .001
                game.screenshot('04-overlay-' + label)
                page.get_by_role('button', name='Закрыть', exact=True).click()
                game.advance(.05)
            assert game.state()['inventory'].count('training-armor') == 1
            game.screenshot('05-armory')
            game.door('PrologueCourtyard')
            game.door('PrologueRoad')
            assert set(game.state()['visited']) == {'PrologueCourtyard', 'PrologueHall', 'PrologueGuardroom', 'PrologueArmory', 'PrologueRoad'}
            print('PASS: four connected castle maps, father/heir, real armor/map/document rewards, inventory/journal/map, quest gate.', flush=True)

            game.export_slot('earned-before-clues')

            game.inspect('wheel-ruts')
            assert game.state()['flags']['wagonCluesSeen'] == ['wheel-ruts']
            assert not any(entry['id'] == 'clue-torn-cloth' for entry in game.state()['journal'])
            game.screenshot('06-first-clue')
            before_reload = game.state()
            game.export_slot('earned-after-first-clue')
            page.reload(wait_until='networkidle')
            page.get_by_role('button', name='Продолжить', exact=True).click()
            game.wait_location('PrologueRoad')
            loaded = game.state()
            assert loaded['flags']['wagonCluesSeen'] == ['wheel-ruts']
            assert loaded['inventory'] == before_reload['inventory']
            assert distance(loaded['position'], before_reload['position']) < 12, (loaded, before_reload)
            assert len(loaded['journal']) == len({entry['id'] for entry in loaded['journal']})
            game.inspect('torn-cloth')
            assert set(game.state()['flags']['wagonCluesSeen']) == {'wheel-ruts', 'torn-cloth'}
            print('PASS: first clue enters journal only after E; F5/continue restores location, equipment and clue without duplicates.', flush=True)

            game.fight_bandits()
            game.inspect('wagon-found', 'objects')
            assert game.state()['flags']['wagonResolved'], game.snapshot()
            game.screenshot('08-resolution')
            if page.locator('.story-action-panel [data-ui="act"]').is_visible():
                page.locator('.story-action-panel [data-ui="act"]').click()
            game.finish_dialogue()
            game.door('PrologueCourtyard')
            assert game.state()['flags']['wagonResolved']
            assert all(not game.state()['flags'][flag] for flag in ['firstAwakeningSeen', 'keeperRingReceived', 'heroKnowsDragon', 'keeperYearStarted'])
            page.set_viewport_size({'width': 1920, 'height': 1080})
            game.advance(.1)
            game.screenshot('09-return-1920x1080')
            assert not errors, errors
            print('PASS: real human combat → wagon resolution → safe castle return; no future-plot flags, missing assets or console errors.', flush=True)

        # Final victory must also survive a real browser reload.
        final_inventory = list(game.state()['inventory'])
        game.export_slot('earned-after-resolution')
        page.reload(wait_until='networkidle')
        page.get_by_role('button', name='Продолжить', exact=True).click()
        game.wait_location('PrologueCourtyard')
        assert game.state()['flags']['wagonResolved']
        assert game.state()['inventory'] == final_inventory
        assert page.evaluate("localStorage.getItem('np:preferences:v1')") == saved_preferences

        # Explicit corruption fixture, using the actual backup earned above.
        slots = game.export_slot('earned-before-corruption')
        assert slots['backup'], 'An earned backup should exist after repeated autosaves'
        backup_state = json.loads(slots['backup'])['state']
        page.evaluate("localStorage.setItem('np.prologue.save.v1','{broken-save')")
        page.reload(wait_until='networkidle')
        page.get_by_role('button', name='Продолжить', exact=True).click()
        game.wait_location(backup_state['location'])
        assert game.state()['flags'] == backup_state['flags']
        assert game.state()['inventory'] == backup_state['inventory']
        game.screenshot('10-backup-recovery')
        print('PASS: final completion survives F5; corrupt primary slot recovers its actually earned backup through Continue.', flush=True)

        # Independent order/death regressions restore a genuine pre-clue slot.
        game.restore_earned_slot(ARTIFACTS / 'earned-before-clues.json')
        assert game.state()['flags']['wagonCluesSeen'] == []
        game.inspect('torn-cloth')
        assert game.state()['flags']['wagonCluesSeen'] == ['torn-cloth']
        assert not any(entry['id'] == 'clue-wheel-ruts' for entry in game.state()['journal'])
        game.inspect('wheel-ruts')
        assert game.state()['flags']['wagonCluesSeen'] == ['torn-cloth', 'wheel-ruts']
        game.approach(game.snapshot()['map']['spawns']['checkpoint'], 24)
        checkpoint = game.state()['checkpoint']['position']
        assert distance(checkpoint, game.snapshot()['map']['spawns']['checkpoint']) < 1, game.snapshot()
        game.walk_axis('x', 1810)
        # Standing still is a real loss: no damage fixture or health assignment.
        game.advance(35)
        assert game.snapshot()['mode'] == 'defeat' and game.state()['health'] == 0
        clues_before_death = list(game.state()['flags']['wagonCluesSeen'])
        game.screenshot('11-actual-defeat')
        page.get_by_role('button', name='К чекпоинту', exact=True).click()
        page.wait_for_function("window.__prologue?.snapshot().mode === 'combat' && !window.__prologue.snapshot().transition")
        assert game.state()['health'] == game.state()['maxHealth']
        assert distance(game.player(), checkpoint) < 10
        assert game.state()['flags']['wagonCluesSeen'] == clues_before_death
        assert game.state()['inventory'] == final_inventory
        game.screenshot('12-checkpoint-recovered')
        print('PASS: restoring an earned slot allows reverse clue order; real enemy damage causes defeat; UI checkpoint recovery preserves clues/equipment.', flush=True)

        # New-game confirmation cannot erase the save on cancel or reset sound.
        game.press('Escape')
        page.get_by_role('button', name='Выход в меню', exact=True).click()
        page.get_by_role('button', name='Новая игра', exact=True).click()
        page.get_by_role('button', name='Нет, вернуться', exact=True).click()
        assert page.get_by_role('button', name='Продолжить', exact=True).is_enabled()
        page.get_by_role('button', name='Новая игра', exact=True).click()
        page.get_by_role('button', name='Да, новая игра', exact=True).click()
        game.wait_location('PrologueCourtyard')
        assert not game.state()['training']['started']
        assert game.state()['inventory'] == ['sword']
        assert game.state()['flags']['wagonCluesSeen'] == []
        assert page.evaluate("localStorage.getItem('np:preferences:v1')") == saved_preferences
        assert not errors, errors
        print('PASS: new-game cancel preserves Continue; confirmed reset clears story while preserving sound settings. All browser checks have zero console/HTTP errors.', flush=True)
    except Exception:
        game.screenshot('FAIL-current')
        try:
            (ARTIFACTS / 'FAIL-state.json').write_text(json.dumps(game.snapshot(), ensure_ascii=False, indent=2))
            game.export_slot('FAIL-earned-slot')
        except Exception:
            pass
        raise
    finally:
        context.close()
        browser.close()
