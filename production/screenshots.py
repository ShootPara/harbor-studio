"""From studio run py production/screenshots.py with a built editor and Edge.
Virtual localhost serves static files only inside Playwright. No TCP dev server.
The real host starts in a new isolated profile with no provider credentials.
"""
import json, os, subprocess, tempfile, time
from pathlib import Path
from urllib.parse import urlsplit, unquote
from playwright.sync_api import sync_playwright

runtime=Path(os.environ.get('HARBOR_TEST_RUNTIME','production')).resolve()
dist=Path(os.environ.get('HARBOR_FRONTEND','apps/editor/dist')).resolve()
out=Path(os.environ.get('HARBOR_SHOTS',Path('docs/screenshots')))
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
    page=browser.new_page(viewport={'width':1440,'height':900},device_scale_factor=1)
    page.set_default_timeout(6200)
    page.add_init_script('sessionStorage.harbor='+json.dumps(session.read_text()))
    page.route('http://127.0.0.1:5180/**',serve)
    api='http://127.0.0.1:'+str(json.loads(session.read_text())['port'])+'/api'
    page.route(api,lambda route:route.fulfill(response=route.fetch()))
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

    def snap(file):
        page.wait_for_selector('#toast',state='hidden')
        page.wait_for_timeout(350)
        page.screenshot(path=out/(file+'.png'))
    click('pilot')
    click('next')
    for _ in range(29):page.keyboard.press('ArrowRight')
    snap('direct')
    click('clip:0:0');page.wait_for_selector('#putclip');snap('action');click('close')
    click('shot:1');click('next')
    for _ in range(23):page.keyboard.press('ArrowRight')
    click('record')
    page.wait_for_selector('#envelope')
    snap('record')
    page.click('#performMode')
    snap('performance')
    click('close');click('sheet');snap('sheet')
    assert not errors,errors
    print('Captured the built studio using the offline practice project.')
with tempfile.TemporaryDirectory(prefix='HarborScreen-') as folder,sync_playwright() as w:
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

