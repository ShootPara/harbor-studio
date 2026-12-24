"""From studio run py production/casting-check.py with a built editor and Edge.
Virtual localhost serves static files only inside Playwright. No TCP dev server.
The real host starts in a new isolated profile with no provider credentials.
"""
import json, os, subprocess, tempfile, time
from pathlib import Path
from urllib.parse import urlsplit, unquote
from playwright.sync_api import sync_playwright

runtime=Path(os.environ.get('HARBOR_TEST_RUNTIME','production')).resolve()
dist=Path(os.environ.get('HARBOR_FRONTEND','apps/editor/dist')).resolve()
out=Path(os.environ.get('HARBOR_CAST_SHOTS',Path(tempfile.gettempdir())/'HarborCastShots'))
out.mkdir(parents=True,exist_ok=True)
assert (dist/'index.html').is_file()
def serve(route):
    target=(dist/(unquote(urlsplit(route.request.url).path).lstrip('/') or 'index.html')).resolve()
    if not target.is_relative_to(dist) or not target.is_file():
        route.fulfill(status=404)
    else:
        types={'.js':'application/javascript','.css':'text/css','.html':'text/html'}
        route.fulfill(path=target,content_type=types.get(target.suffix,'application/octet-stream'))
def run(browser,session):
    page=browser.new_page(viewport={'width':1280,'height':720},device_scale_factor=1.5)
    page.set_default_timeout(6200)
    page.add_init_script('sessionStorage.harbor='+json.dumps(session.read_text()))
    page.route('http://127.0.0.1:5180/**',serve)
    api='http://127.0.0.1:'+str(json.loads(session.read_text())['port'])+'/api'
    def handle(route):
        data=route.request.post_data_json if route.request.method=='POST' else {}
        if data.get('op')=='generate':
            if data['kind']=='voices':
                return route.fulfill(json=dict(ok=True,voices=[],models=[],restrictedVoices=True,restrictedModels=True))
            return route.fulfill(json=dict(ok=False,message='Test permission denied.'))
        route.fulfill(response=route.fetch())
    page.route(api,handle)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto('http://127.0.0.1:5180/')
    def click(name):
        page.locator('[data-do="'+name+'"]:visible').first.click()
        page.wait_for_timeout(250)
    def status():
        return page.evaluate("""async()=>{const session=JSON.parse(sessionStorage.harbor);
        return (await fetch('http://127.0.0.1:'+session.port+'/api',{method:'POST',
          body:JSON.stringify({op:'get'}),headers:{'Content-Type':'application/json',
          Authorization:'Bearer '+session.token}})).json()}""")

    click('pilot');click('shot:1');click('audio');click('voices')
    click('fetchvoices')
    assert 'Manual IDs' in page.inner_text('#availability')
    page.fill('#voice','sample-voice')
    page.fill('#voiceLabel','Test actor')
    page.fill('#model','draft-voice')
    page.select_option('#operation','convert')
    page.fill('#model','conversion-model')
    page.select_option('#sourceCue',index=1)
    page.locator('#tuning summary').click()
    page.fill('#stability','0.4')
    page.select_option('#operation','tts')
    assert page.input_value('#model')=='draft-voice'
    page.fill('#prompt','There it is!')
    click('generate')
    assert 'permission denied' in page.inner_text('#voiceResult')
    click('cast')
    actor=status()['project']['shots'][1]['actors'][0]
    assert actor['ttsModel']=='draft-voice' and actor['convertModel']=='conversion-model'
    assert actor['casting']['elevenlabs']['convertSettings']['stability']==.4
    click('audio');click('voices');page.select_option('#operation','convert')
    assert page.input_value('#voiceLabel')=='Test actor'
    assert page.input_value('#model')=='conversion-model'
    assert not page.locator('#prompt').is_visible()
    page.select_option('#speechProvider','openai')
    assert page.input_value('#voice')=='' and page.locator('#operation').is_disabled()
    assert not errors,errors
    print('Manual casting, permission error, provider isolation, independent TTS and conversion presets passed.')
with tempfile.TemporaryDirectory(prefix='HarborCast-') as folder,sync_playwright() as w:
    env=dict(os.environ,HARBOR_HOME=folder,OPENAI_API_KEY='',ELEVENLABS_API_KEY='')
    host=subprocess.Popen([os.getenv('HARBOR_TEST_NODE','node'),runtime/'host.mjs',str(os.getpid())],env=env)
    try:
        session=Path(folder)/'session.json'
        for _ in range(140):
            if session.is_file():break
            time.sleep(.05)
        assert json.loads(session.read_text())['pid']==host.pid
        browser=w.chromium.launch(channel='msedge',headless=True)
        try: run(browser,session)
        finally: browser.close()
    finally:
        host.terminate()
        host.wait(timeout=10)

