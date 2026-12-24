"""From studio run py production/timeline-check.py with a built editor and Edge.
Virtual localhost serves static files only inside Playwright. No TCP dev server.
The real host starts in a new isolated profile with no provider credentials.
"""
import json, os, subprocess, tempfile, time
from pathlib import Path
from urllib.parse import urlsplit, unquote
from playwright.sync_api import sync_playwright

runtime=Path(os.environ.get('HARBOR_TEST_RUNTIME','production')).resolve()
dist=Path(os.environ.get('HARBOR_FRONTEND','apps/editor/dist')).resolve()
out=Path(os.environ.get('HARBOR_TIMELINE_SHOTS',Path(tempfile.gettempdir())/'HarborTimelineShots'))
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
    def clip():
        return status()['project']['shots'][0]['actors'][0]['clips'][0]
    def edge(selector,which,delta,frames=240,abort=False):
        grip=page.locator(selector+' i[data-trim="'+which+'"]').first
        grip.scroll_into_view_if_needed()
        page.wait_for_timeout(80)
        b=grip.bounding_box()
        x=b['x']+b['width']/2
        y=b['y']+2
        ratio=page.locator('.ruler .rail').bounding_box()['width']/frames
        page.mouse.move(x,y)
        page.mouse.down()
        page.mouse.move(x+delta*ratio,y,steps=7)
        assert page.locator('.trim-tip').count()==1,page.locator('body').inner_text()[-350:]
        if abort: page.keyboard.press('Escape')
        page.mouse.up()
        page.wait_for_timeout(540)
        assert not page.locator('dialog[open]').count()
    try:
        click('pilot')
        page.wait_for_selector('#stage')
        before=status()['revision']
        edge('.motion','start',6,abort=True)
        assert status()['revision']==before and clip()['start']==0
        edge('.motion','start',6)
        assert clip()['start']==6 and clip()['sourceOffset']==6
        assert status()['revision']==before+1
        click('undo')
        assert clip()['start']==0
        click('redo')
        click('timefit:shot')
        click('zoom:in')
        page.locator('.tracks').evaluate('e=>e.scrollLeft=340')
        edge('.motion','end',-9,frames=96)
        assert clip()['end']==39,clip()
        assert page.locator('.tracks').evaluate('e=>e.scrollLeft')>300
        page.keyboard.press('Control+ArrowRight')
        page.wait_for_timeout(300)
        assert clip()['end']==40
        page.keyboard.press('Shift+ArrowLeft')
        page.wait_for_timeout(300)
        assert clip()['start']==5
        click('timefit:episode')
        click('lockactor')
        edge('.motion','start',8)
        assert clip()['start']==5
        click('lockactor')
        edge('.sfx','start',6)
        cue=status()['project']['audio'][1]
        assert cue['start']==6 and cue['trim']==.25, cue['start']
        assert cue['analysis']['trim']==.25
        click('undo')
        assert status()['project']['audio'][1]['start']==0
        edge('.dialogue','end',-3)
        line=status()['project']['audio'][0]
        assert line['duration']==69 and line['reviewTiming'] and line['overrides'][0]['start']==70
        click('undo')
        page.fill('#x','376')
        click('key')
        key=status()['project']['shots'][0]['actors'][0]['keys'][0]
        assert key['x']==376 and 'arm' not in key and 'head' not in key
        click('camera')
        for width,height in [(1280,720),(900,600),(740,540),(640,480)]:
            page.set_viewport_size(dict(width=width,height=height))
            page.wait_for_timeout(260)
            assert page.locator('[data-do=setcam]').first.is_visible()
            for sel in ('.work','header','.center>.bar','.timeline>.bar','.transport','.tools nav','.workspace aside:first-child nav'):
                overflow=page.locator(sel).first.evaluate('e=>e.scrollWidth-e.clientWidth')
                assert overflow<=1,(width,sel,overflow)
            page.screenshot(path=out/('timeline-'+str(width)+'.png'),scale='css')
        page.emulate_media(forced_colors='active')
        divider=page.locator('#split')
        divider.focus()
        value=int(divider.get_attribute('aria-valuenow'))
        page.keyboard.press('ArrowDown')
        assert int(divider.get_attribute('aria-valuenow'))==value-16
        assert page.locator('.dot').first.get_attribute('aria-label')
        page.locator('[data-do="timefit:shot"]').focus()
        page.keyboard.press('Enter')
        page.wait_for_timeout(250)
        assert page.evaluate("document.activeElement.dataset.do")=='timefit:shot'
        page.screenshot(path=out/'timeline-contrast.png',scale='css')
        assert not errors,errors
        print('Action and audio edge drag, zoom and scroll, Escape, lock, Undo/Redo, keyboard, sparse keys and 4 layouts passed at 1.5x.')
    except Exception:
        page.screenshot(path=out/'timeline-error.png',scale='css')
        print('Browser errors',errors)
        raise
with tempfile.TemporaryDirectory(prefix='HarborTimeline-') as folder,sync_playwright() as w:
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

