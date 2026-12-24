"""Recreate Harbor Post with controls, MCP edits and a plan. See docs/HARBOR-ROUTES.md."""
import functools
import hashlib
import http.server
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import threading
import time
import uuid

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
RUNTIME = Path(os.getenv('HARBOR_TEST_RUNTIME') or Path(os.environ['LOCALAPPDATA'])/'Harbor Studio/runtime').resolve()
FRONTEND = Path(os.getenv('HARBOR_FRONTEND') or ROOT/'apps/editor/dist').resolve()
NODE = RUNTIME/'node.exe'
CHECK = [NODE, Path(__file__).with_suffix('.mjs')]
SHEET = [
    (0, 96, 'Tavi crosses the pier, stops and points right.', '', 'Morning tide under the episode.'),
    (96, 168, 'Close shot. Hold happy eyes from frame 24.', 'There it is!', ''),
    (168, 240, 'Cut to the lighthouse.', '', 'Fog signal.'),
]
GESTURES = [('blink', 7, 11, 1), ('brow', 12, 22, 1), ('nod', 16, 32, 7)]


def uid():
    return str(uuid.uuid4())


class Bridge:
    def __init__(self, proc):
        self.proc = proc

    def request(self, method, params, notify=False):
        msg = dict(jsonrpc='2.0', method=method, params=params)
        if not notify:
            msg['id'] = uid()
        self.proc.stdin.write((json.dumps(msg)+'\n').encode())
        self.proc.stdin.flush()
        if not notify:
            reply = json.loads(self.proc.stdout.readline())
            assert reply['id'] == msg['id'] and 'result' in reply, method
            return reply['result']

    def call(self, op, **args):
        result = self.request('tools/call', dict(name='studio_'+op, arguments=args))['structuredContent']
        assert result['ok'], (op, result.get('message'), result.get('code'))
        return result

    def edit(self, op, **args):
        status = self.call('status')
        return self.call(op, projectId=status['projectId'], expectedRevision=status['revision'], requestId=uid(), **args)

    def inspect(self):
        return self.call('inspect', includeMedia=True)['project']

    def save_and_reopen(self):
        self.edit('save')
        before = self.inspect()
        self.call('open', projectId=before['id'])
        assert self.inspect() == before
        return before


def manual(page, rpc):
    def click(command):
        page.locator(f'[data-do="{command}"]:visible').first.click()
        page.wait_for_timeout(210)

    def fill(**values):
        for key, val in values.items():
            page.fill('#'+key, str(val))

    def advance(count):
        click('next')
        for _ in range(count-1):
            page.keyboard.press('ArrowRight')

    def shot(name, frames, background='pier'):
        click('panel:Shot')
        fill(shotname=name, duration=frames)
        page.select_option('#bg', background)
        click('setshot')
        if frames != 96:
            click('trimconfirm')

    def tavi(x):
        click('dock:Library')
        click('asset:0')
        click('panel:Direct')
        fill(x=x, y=942, scale=1.15)
        click('key')
        click('dock:Shots')

    def sound(track, file):
        click('audio')
        page.select_option('#bus', track)
        fill(soundPath=RUNTIME/'sample'/file)
        click('frompath')
        page.wait_for_selector('dialog', state='hidden')
        page.wait_for_timeout(350)

    def levels(index, title, gain, fade_out=0):
        click('mix')
        click(f'event:{index}')
        fill(eventname=title, gain=gain, fo=fade_out)
        click('timing')
        page.wait_for_selector('dialog', state='hidden')
        page.wait_for_timeout(350)

    click('new')
    fill(title='Harbor Post')
    click('create')
    page.wait_for_selector('#stage')
    shot('On the pier', 96)
    tavi(350)
    advance(48)
    fill(x=940, arm=90)
    click('key')
    advance(47)
    assert '95 /' in page.inner_text('#local')
    click('key')
    click('first')
    click('action')
    page.select_option('#recipe', 'walk')
    page.check('#repeat')
    page.click('#putclip')
    page.wait_for_selector('dialog', state='hidden')
    print('Editor built pier, walk and held point.', flush=True)

    click('add')
    shot('There it is!', 72)
    tavi(780)
    page.select_option('#expression', 'neutral')
    page.wait_for_timeout(280)
    click('camera')
    fill(pan=-160, tilt=-88, zoom=1.8)
    click('setcam')
    click('panel:Direct')
    sound('dialogue', 'line.wav')
    click('record')
    page.wait_for_selector('#envelope')
    fill(script='There it is!')
    page.select_option('#shape', 'X')
    fill(**{'from': 70, 'until': 72})
    page.click('#correct')
    for channel, start, end, amount in GESTURES:
        page.select_option('#gesture', channel)
        fill(strength=amount, **{'from': start, 'until': end})
        page.click('#add')
    page.click('#accept')
    page.wait_for_selector('#envelope', state='hidden')
    advance(24)
    assert '24 /' in page.inner_text('#local')
    page.select_option('#expression', 'happy')
    page.wait_for_timeout(350)
    print('Editor added dialogue, camera, mouth correction, gestures and expression.', flush=True)

    click('add')
    shot('The lighthouse', 72, 'tower')
    sound('sfx', 'sfx.wav')
    levels(1, 'Fog signal', .35)
    click('first')
    sound('music', 'bed.wav')
    levels(2, 'Morning tide', .24, .6)

    click('sheet')
    page.fill('[data-length]', '240f')
    page.fill('[data-interval]', '96f')
    page.click('[data-sheet=fill]')
    for i, row in enumerate(SHEET, 1):
        for name, value in zip(('start', 'end', 'direction', 'dialogue', 'sound'), row):
            page.fill(f'[aria-label="Row {i} {name}"]', f'{value}f' if isinstance(value, int) else value)
    page.click('[data-sheet=apply]')
    page.wait_for_selector('[data-sheet=apply]', state='hidden')
    click('save')
    before = rpc.inspect()
    click('file')
    click('home')
    click('open:0')
    page.wait_for_selector('#stage')
    assert rpc.inspect() == before
    print('Editor added lighthouse, effect, global bed and three directions. Saved and reopened.', flush=True)
    return before


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class LocalServer(http.server.ThreadingHTTPServer):
    address_family = socket.AF_INET6


def main():
    assert __debug__, 'Run Python without -O to keep acceptance checks enabled.'
    assert NODE.is_file() and (FRONTEND/'index.html').is_file(), 'Build the editor and install the runtime first.'
    with tempfile.TemporaryDirectory(prefix='HarborPost-') as work:
        env = dict(os.environ, HARBOR_HOME=work, OPENAI_API_KEY='', ELEVENLABS_API_KEY='')
        session = Path(work)/'session.json'
        host = subprocess.Popen([NODE, RUNTIME/'host.mjs', str(os.getpid())], env=env)
        try:
            for _ in range(200):
                if session.exists():
                    break
                time.sleep(.05)
            assert json.loads(session.read_text())['pid'] == host.pid
            bridge = subprocess.Popen([NODE, RUNTIME/'mcp.mjs'], env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE)
            try:
                rpc = Bridge(bridge)
                rpc.request('initialize', dict(protocolVersion='2025-06-18', capabilities={}, clientInfo=dict(name='harbor-routes', version='1.1.1')))
                rpc.request('notifications/initialized', {}, True)
                print('Isolated host', rpc.call('status')['version'], flush=True)
                result = run_editor(rpc, session)
                verify(rpc, result, Path(work))
            finally:
                bridge.stdin.close()
                bridge.wait(timeout=10)
        finally:
            host.terminate()
            host.wait(timeout=10)


def run_editor(rpc, session):
    handler = functools.partial(Quiet, directory=str(FRONTEND))
    with LocalServer(('::1', 5180), handler) as server, sync_playwright() as w:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = w.chromium.launch(channel='msedge', headless=True, args=['--host-resolver-rules=MAP localhost [::1]'])
        try:
            page = browser.new_page(viewport=dict(width=1440, height=900))
            page.set_default_timeout(9000)
            page.add_init_script('sessionStorage.harbor='+json.dumps(session.read_text()))
            errors = []
            page.on('pageerror', lambda err: errors.append(str(err)))
            page.goto('http://localhost:5180')
            result = manual(page, rpc)
            assert not errors, errors
            return result
        finally:
            browser.close()
            server.shutdown()


def directions():
    return dict(sheetDuration=240, sheetInterval=96, sheet=[
        dict(id=uid(), start=a, end=b, direction=d, dialogue=t, sound=s) for a, b, d, t, s in SHEET
    ])


def project(shots, audio, **extra):
    return dict(id=uid(), name='Harbor Post', width=1920, height=1080, fps=24,
                shots=shots, audio=audio, mix={}, notes=[], **extra)


def actor(x=960):
    return dict(name='Tavi', id=uid(), kind='tavi', x=x, y=942, scale=1.15,
                view='right', rotation=0, keys=[], clips=[], attach=[], cels=[])


def shot(name, frames, background, *actors):
    return dict(id=uid(), name=name, duration=frames, background=background,
                actors=list(actors), camera=dict(x=0, y=0, zoom=1))


def cues(media, line, tower, speaker):
    def cue(file, title, bus, owner):
        return dict(**media[file], id=uid(), name=title, bus=bus, shotId=owner, gain=1,
                    trim=0, speed=1, start=0, overrides=[])
    dialogue = cue('line', 'There it is!', 'dialogue', line['id'])
    dialogue.update(actorId=speaker['id'], text='There it is!')
    effect = cue('sfx', 'Fog signal', 'sfx', tower['id'])
    bed = cue('bed', 'Morning tide', 'music', None)
    effect['mouth'] = bed['mouth'] = []
    return [dialogue, effect, bed]


def walk_recipe(walker):
    return json.loads(subprocess.check_output([*CHECK, 'walk'], input=json.dumps(walker).encode(), cwd=RUNTIME))


def directed(rpc, media):
    # The API creates shots and imports media via studio_create. Key the
    # performance, walk, camera, lip correction and levels through typed edits.
    walking, speaking = actor(), actor()
    pier = shot('On the pier', 96, 'pier', walking)
    line = shot('There it is!', 72, 'pier', speaking)
    tower = shot('The lighthouse', 72, 'tower')
    audio = cues(media, line, tower, speaking)
    audio[0]['mouth'] = []
    setup = project([pier, line, tower], audio, **directions())
    rpc.call('create', project=setup, requestId=uid())
    first = dict(shotId=pier['id'], actorId=walking['id'])
    second = dict(shotId=line['id'], actorId=speaking['id'])
    rpc.edit('pose', **first, frame=0, pose=dict(x=350))
    for frame in (48, 95):
        rpc.edit('pose', **first, frame=frame, pose=dict(x=940, arm=90))
    rpc.edit('clip', **first, clip=dict(**walk_recipe(walking), id=uid(), start=0, end=48,
                                        timing='speed', speed=1, repeat=True))
    rpc.edit('actor', **second, settings=dict(x=780))
    for frame, expression in [(0, 'neutral'), (24, 'happy')]:
        rpc.edit('expression', **second, frame=frame, expression=expression)
    rpc.edit('camera', shotId=line['id'], frame=0, camera=dict(x=-160, y=-88, zoom=1.8))
    cue = audio[0]['id']
    rpc.edit('lipsync', cueId=cue)
    rpc.edit('mouth', cueId=cue, event=dict(id=uid(), start=70, end=72, shape='X'))
    for channel, start, end, amount in GESTURES:
        rpc.edit('gesture', cueId=cue, event=dict(id=uid(), type=channel, start=start, end=end, amount=amount))
    rpc.edit('take', cueId=audio[1]['id'], settings=dict(gain=.35))
    rpc.edit('take', cueId=audio[2]['id'], settings=dict(gain=.24, fadeOut=.6))
    return rpc.save_and_reopen()


def planned(rpc, media):
    blank = project([shot('Empty', 96, 'blank')], [])
    rpc.call('create', project=blank, requestId=uid())
    walking, speaking = actor(350), actor(780)
    walking['keys'] = [dict(frame=0, x=350), dict(frame=48, x=940, arm=90), dict(frame=95, x=940, arm=90)]
    walking['clips'] = [dict(**walk_recipe(walking), id=uid(), start=0, end=48, repeat=2, bridge=0)]
    speaking['keys'] = [dict(frame=0, expression='neutral'), dict(frame=24, expression='happy')]
    pier = shot('On the pier', 96, 'pier', walking)
    line = shot('There it is!', 72, 'pier', speaking)
    line['camera'] = dict(x=-160, y=-88, zoom=1.8)
    tower = shot('The lighthouse', 72, 'tower')
    audio = cues(media, line, tower, speaking)
    audio[0].update(overrides=[dict(id=uid(), start=70, end=72, manual=True, shape='X')],
                    acting=[dict(id=uid(), manual=True, type=k, start=a, end=b, amount=m)
                            for k, a, b, m in GESTURES])
    audio[1].update(gain=.35)
    audio[2].update(gain=.24, fadeOut=.6)
    spec = dict(version=1, fps=24, replace=True, shots=[pier, line, tower], audio=audio, **directions())
    rev = rpc.call('status')['revision']
    rpc.edit('plan', plan=spec, dryRun=True)
    assert rpc.call('status')['revision'] == rev and rpc.inspect()['shots'] == blank['shots']
    rpc.edit('plan', plan=spec)
    assert rpc.call('status')['revision'] == rev+1
    return rpc.save_and_reopen()


def check_roles(p, media):
    assert (p['width'], p['height'], p['fps']) == (1920, 1080, 24)
    assert [(s['name'], s['background'], s['duration']) for s in p['shots']] == [
        ('On the pier', 'pier', 96), ('There it is!', 'pier', 72), ('The lighthouse', 'tower', 72)]
    pier, line, tower = p['shots']
    assert [len(s['actors']) for s in p['shots']] == [1, 1, 0]
    walking, speaking = pier['actors'][0], line['actors'][0]
    assert walking['id'] != speaking['id']
    for a in (walking, speaking):
        assert (a['kind'], a['name'], a['view']) == ('tavi', 'Tavi', 'right')
        assert not a.get('assetId') and not a.get('cels')
    walk, = walking['clips']
    assert (walk['type'], walk['start'], walk['end']) == ('walk', 0, 48)
    assert (walk['origin'], walk['recipeVersion'], walk['sourceDuration']) == ('starter', 1, 24)
    assert (p['sheetDuration'], p['sheetInterval']) == (240, 96)
    assert [(r['start'], r['end'], r['direction'], r['dialogue'], r['sound']) for r in p['sheet']] == SHEET
    expected = cues(media, line, tower, speaking)
    for actual, target, gain, fade in zip(p['audio'], expected, (1, .35, .24), (0, 0, .6), strict=True):
        for field in ('name', 'actorId', 'bus', 'shotId', 'src', 'duration', 'start', 'trim', 'speed'):
            assert actual.get(field) == target.get(field), (target['name'], field)
        assert (actual['gain'], actual.get('fadeOut', 0)) == (gain, fade)
    dialogue = p['audio'][0]
    assert dialogue['mouth'] == media['line']['mouth'] and dialogue['text'] == 'There it is!'
    assert [(e['type'], e['start'], e['end'], e['amount']) for e in dialogue['acting']] == GESTURES
    assert [(e['start'], e['end'], e['shape']) for e in dialogue['overrides']] == [(70, 72, 'X')]


def deliver(rpc, p, target):
    rpc.call('open', projectId=p['id'])
    target.mkdir()
    task = rpc.edit('render', preset='final', outputDir=str(target))
    for _ in range(600):
        job = next(j for j in rpc.call('status')['jobs'] if j['id'] == task['jobId'])
        if job['state'] in ('failed', 'cancelled', 'completed'):
            break
        time.sleep(.5)
    assert job['state'] == 'completed', (job['state'], job.get('message'))
    result = job['result']
    info = result['verification']
    assert info['frames'] == 240 and info['rate'] == '24/1' and info['maxRgbError'] < 15
    assert {0, 47, 48, 95, 96, 119, 120, 167, 168, 239} <= set(info['checkedFrames'])
    assert abs(info['decodedSamples'] - 480000) <= 1024
    ffmpeg = shutil.which('ffmpeg') or r'C:\Program Files\ffmpeg\bin\ffmpeg.exe'
    source = [ffmpeg, '-v', 'error', '-xerror', '-i', result['path']]
    video = subprocess.check_output(source + ['-map', '0:v:0', '-pix_fmt', 'yuv420p', '-f', 'hash',
                                              '-hash', 'sha256', 'pipe:1']).decode().strip()
    pcm = subprocess.check_output(source + ['-map', '0:a:0', '-ar', '48000', '-ac', '2', '-f', 's16le', 'pipe:1'])
    assert len(pcm) == info['decodedSamples'] * 4
    # Include any AAC padding in the hash. Require audible content in each of
    # the three shot windows, even if the decoded stream length is correct.
    for start, end in [(0, 192000), (192000, 336000), (336000, 480000)]:
        assert max(memoryview(pcm)[4*start:4*end].cast('h')) > 100
    print(target.name, info, flush=True)
    return video, hashlib.sha256(pcm).hexdigest()


def verify(rpc, manual_project, folder):
    media = json.loads(subprocess.check_output([*CHECK, 'measure'], cwd=RUNTIME))
    results = dict(editor=manual_project, mcp=directed(rpc, media), plan=planned(rpc, media))
    assert len({p['id'] for p in results.values()}) == 3
    for route, p in results.items():
        rpc.call('open', projectId=p['id'])
        assert rpc.inspect() == p
        check_roles(p, media)
        print(route, 'reopened with matching shots, sheet, source audio, cue timing and performance.', flush=True)
    subprocess.run(CHECK, input=json.dumps(results).encode(), cwd=RUNTIME, check=True)
    hashes = {route: deliver(rpc, p, folder/route) for route, p in results.items()}
    assert len(set(hashes.values())) == 1, hashes
    print('All three final MP4s match after decoding. Picture and PCM hashes:', hashes['editor'])


if __name__ == '__main__':
    main()

