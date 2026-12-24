"""Compare a performance correction through the UI, installed MCP and plan input.
Run with py production/parity-check.py from studio after building the editor.
Only the packaged practice plan is loaded. All changes go to a new temporary profile.
"""
import copy
import functools
import http.server
import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading
import time
import uuid
from playwright.sync_api import sync_playwright

runtime = Path(os.environ['LOCALAPPDATA']) / 'Harbor Studio/runtime'
plan = json.loads(Path(os.getenv('HARBOR_PARITY_PLAN','dist/windows/1.1.3/upload/Harbor-Post.plan.json')).read_text(encoding='utf8'))
def uid():
    return str(uuid.uuid4())

def incomplete():
    project = dict(id=uid(), name='Performance check', width=1920, height=1080,
                   **copy.deepcopy({k:v for k,v in plan.items() if k not in ['version', 'replace']}))
    project['shots'][1]['actors'][0]['keys'] = []
    return project

class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

def compare(bridge, session):
    def call(tool, **arguments):
        request = dict(id=uid(), jsonrpc='2.0', method='tools/call',
                       params=dict(name='studio_'+tool, arguments=arguments))
        bridge.stdin.write((json.dumps(request)+'\n').encode())
        bridge.stdin.flush()
        answer = json.loads(bridge.stdout.readline())
        assert 'error' not in answer, tool
        data = answer['result']['structuredContent']
        assert data['ok'], (tool, data.get('code'))
        return data

    def create():
        project = incomplete()
        call('create', project=project, requestId=uid())
        return project['id']

    def edit(op, project_id, **more):
        state = call('status')
        assert state['projectId'] == project_id
        return call(op, projectId=project_id, expectedRevision=state['revision'], requestId=uid(), **more)

    def check(label, identity):
        actual = call('inspect', includeMedia=True)['project']
        assert actual['id'] == identity
        if identity == manual:
            keys = actual['shots'][1]['actors'][0]['keys']
            assert len(keys)==2
            for key in keys:
                assert key.pop('manual') is True
        def verify_timing(value):
            if isinstance(value,list):
                for item in value:
                    verify_timing(item)
            if isinstance(value,dict):
                for k,v in value.pop('_timing',{}).items():
                    assert value[k] == v, (label, k)
                for item in value.values():
                    verify_timing(item)
        if label == 'Plan import':
            assert actual['shots'][0]['_timing']['duration'] == 96
            verify_timing(actual)
        for field in ['shots','audio','fps','sheet','mix']:
            assert actual[field] == plan[field], (label, field)
        print(label, 'matched all shots, performance keys, cue data, source media, sheet, frame rate and mix.')

    manual = create()
    with sync_playwright() as api:
        browser = api.chromium.launch(channel='msedge', headless=True)
        page = browser.new_page(viewport={'width':1440,'height':900})
        page.set_default_timeout(8000)
        page.add_init_script('sessionStorage.harbor='+json.dumps(session.read_text()))
        page.goto('http://127.0.0.1:5180')
        def click(name):
            page.locator('[data-do="'+name+'"]:visible').first.click()
            page.wait_for_timeout(280)
        def line():
            click('shot:1')
            for i in range(24):
                page.keyboard.press('ArrowRight')
            page.wait_for_function("document.querySelector('#local').textContent === 'F 24 / 71'")
        click('open:0')
        click('shot:1')
        for expression in ['sad','neutral']:
            page.select_option('#expression',expression)
            page.wait_for_timeout(400)
        line()
        page.select_option('#expression','happy')
        page.wait_for_timeout(500)
        check('Manual edit before Save',manual)
        edit('pose',manual,actorId='tavi-line',shotId='line',frame=24,pose={'expression':'sad'})
        page.wait_for_function("document.querySelector('#expression')?.value === 'sad'")
        click('undo')
        click('redo')
        click('undo')
        click('save')
        click('file')
        click('home')
        click('open:0')
        line()
        assert page.input_value('#expression') == 'happy'
        check('Live MCP over unsaved UI work, manual Undo, Redo, Undo, Save and reopen',manual)
        browser.close()
    directed = create()
    for frame, expression in [(0,'neutral'),(24,'happy')]:
        edit('pose',directed,actorId='tavi-line',shotId='line',frame=frame,pose={'expression':expression})
    edit('save',directed)
    check('MCP edits',directed)
    bulk = create()
    edit('plan',bulk,plan=plan)
    check('Plan import',bulk)
    assert len({manual,directed,bulk}) == 3

with tempfile.TemporaryDirectory(prefix='HarborParity-') as profile, http.server.ThreadingHTTPServer(
        ('127.0.0.1',5180), functools.partial(Handler,directory='apps/editor/dist')) as server:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    env = dict(os.environ,HARBOR_HOME=profile)
    session = Path(profile) / 'session.json'
    host = subprocess.Popen([runtime/'node.exe',runtime/'host.mjs',str(os.getpid())],env=env)
    try:
        for _ in range(150):
            if session.exists():
                break
            time.sleep(.05)
        assert json.loads(session.read_text())['pid']==host.pid
        bridge = subprocess.Popen([runtime/'node.exe',runtime/'mcp.mjs'],env=env,
                                  stdin=subprocess.PIPE,stdout=subprocess.PIPE)
        try:
            compare(bridge,session)
        finally:
            bridge.stdin.close()
            bridge.wait(timeout=5)
    finally:
        server.shutdown()
        host.terminate()
        host.wait(timeout=5)
