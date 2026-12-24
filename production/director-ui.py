"""Exercise the built editor, staged movie and scoped revision in an isolated Edge profile."""
from pathlib import Path
import functools
import http.server
import json
import os
import subprocess
import tempfile
import threading
import time
from playwright.sync_api import sync_playwright

runtime = Path(os.getenv("HARBOR_TEST_RUNTIME") or (Path(os.environ["LOCALAPPDATA"]) / "Harbor Studio/runtime")).resolve()
node = os.getenv("HARBOR_TEST_NODE") or (runtime / "node.exe")
dist = Path(os.getenv("HARBOR_FRONTEND", "apps/editor/dist")).resolve()
out = Path(os.getenv("HARBOR_SCREENSHOTS", "dist/checks/director")).resolve()
out.mkdir(exist_ok=True, parents=True)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args): pass


def run(page, session):
    page.set_default_timeout(18000)
    page.add_init_script("sessionStorage.harbor="+json.dumps(session.read_text()))
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))

    def direct(id):
        page.locator('#director-brief:not([aria-busy]) [data-direct="'+id+'"]').click()

    def click(id):
        page.locator('[data-do="'+id+'"]:visible').first.click()

    def state():
        return page.evaluate("""async () => {
          const {token,port}=JSON.parse(sessionStorage.harbor)
          const req=await fetch('http://127.0.0.1:'+port+'/api',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({op:'get'})})
          const {revision,project:p}=await req.json()
          return {revision,title:p.titles[0].text,contacts:p.director.contacts,actors:p.shots.map(s=>s.actors.map(a=>a.id)),camera:p.shots[0].camera}
        }""")

    def review():
        direct('preview')
        page.locator('#db-video').wait_for(timeout=90000)
        page.wait_for_function("document.querySelector('#db-video')?.readyState>=2")
        page.evaluate("document.querySelector('#db-video').currentTime=2")
        page.wait_for_function("document.querySelector('#db-video')?.currentTime===2")
        page.check('#db-picture')
        page.check('#db-sound')
        page.fill('#db-notes','Automated UI regression fixture only. No creative approval.')
        direct('commit')
        page.wait_for_selector('dialog', state='hidden')

    try:
        page.goto('http://127.0.0.1:5180')
        click('brief')
        page.fill('#db-brief','UI fixture with four guests and two bathers.')
        page.screenshot(path=out/'brief.png')
        page.fill('#db-hosts','4')
        direct('stage')
        page.wait_for_selector('.db-error:visible')
        assert 'Six seats' in page.inner_text('.db-error')
        page.fill('#db-hosts','2')
        direct('stage')
        page.wait_for_selector('#director-brief:not([aria-busy]) .db-scenes canvas')
        assert page.evaluate("Array.from(document.querySelectorAll('.db-scenes canvas')).every(c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((x,i)=>i%4===1&&x>100))")
        page.screenshot(path=out/'storyboard.png')
        direct('pause')
        direct('resume')
        review()
        page.wait_for_selector('#stage')
        click('camera')
        page.fill('#zoom','1.04')
        click('setcam')
        page.wait_for_timeout(600)
        before = state()
        assert len(before['contacts']) == 4
        assert any(c.get('zoom')==1.04 for c in before['camera']['keys'])
        click('brief')
        assert page.input_value('#db-role')==before['contacts'][-1]['role']
        page.select_option('#db-size','large')
        page.screenshot(path=out/'edit.png')
        direct('adjust')
        review()
        after = state()
        assert after['camera']==before['camera']
        assert after['contacts'][:-1]==before['contacts'][:-1]
        assert after['contacts'][-1]['frame']==before['contacts'][-1]['frame']+8
        click('undo')
        page.wait_for_timeout(500)
        assert state()['contacts']==before['contacts']
        click('redo')
        page.wait_for_timeout(500)
        assert state()['contacts']==after['contacts']
        click('titletrack:0')
        page.fill('#db-text','OLÁ!')
        page.screenshot(path=out/'title.png')
        direct('applytitle')
        page.wait_for_selector('dialog',state='hidden')
        assert state()['title']=='OLÁ!'
        click('save')
        page.wait_for_timeout(500)
        click('file')
        click('home')
        click('open:0')
        page.wait_for_selector('#stage')
        assert state()['title']=='OLÁ!'
        page.set_viewport_size({'width':900,'height':600})
        click('brief')
        direct('new')
        page.select_option('#db-show','harbor')
        page.check('#db-dialogue')
        assert page.evaluate("document.querySelector('article').scrollWidth <= document.querySelector('article').clientWidth")
        page.screenshot(path=out/'small.png')
        page.get_by_text('Save these show settings').click()
        page.fill('#db-variantName','Pier performance')
        direct('register')
        page.wait_for_function("document.querySelector('#db-show')?.selectedOptions[0]?.textContent.includes('Pier performance')")
        variant=page.input_value('#db-show')
        page.select_option('#db-show','spring')
        page.select_option('#db-show',variant)
        assert page.is_checked('#db-dialogue')
        direct('stage')
        page.wait_for_selector('.db-scenes canvas')
        direct('cancel')
        direct('runs')
        page.wait_for_selector('.db-run')
        assert not errors,errors
        print('PASS: capacity rejected, storyboard, pause/resume, video loaded, two commits, camera preserved, isolated entry revision, undo/redo, accented title save/reopen, 900x600 Tavi with dialogue staged and cancelled.')
    except Exception:
        page.screenshot(path=out/'failure.png')
        print(page.locator('dialog article').inner_text()[:1200],page.locator('#toast').text_content(),errors)
        raise


with tempfile.TemporaryDirectory(prefix='HarborDirector-') as home, http.server.ThreadingHTTPServer(('127.0.0.1',5180),functools.partial(Quiet,directory=str(dist))) as server:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    env=dict(os.environ,HARBOR_HOME=home,OPENAI_API_KEY='',ELEVENLABS_API_KEY='')
    session=Path(home)/'session.json'
    host=subprocess.Popen([node,runtime/'host.mjs',str(os.getpid())],env=env)
    try:
        for _ in range(200):
            if session.exists(): break
            time.sleep(.05)
        assert json.loads(session.read_text())['pid']==host.pid
        with sync_playwright() as pw:
            browser=pw.chromium.launch(channel="msedge",headless=True)
            try: run(browser.new_page(viewport={'width':1366,'height':768}),session)
            finally: browser.close()
    finally:
        server.shutdown()
        host.terminate()
        host.wait(timeout=10)
