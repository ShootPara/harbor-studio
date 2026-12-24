"""From studio run py production/casting-check.py with a built editor and Edge.
Virtual localhost serves static files only inside Playwright. No TCP dev server.
The real host starts in a new isolated profile with no provider credentials.
"""
import base64, io, json, os, subprocess, tempfile, time, wave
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
    fixtures=os.getenv('HARBOR_VOICE_FIXTURES')
    readings=os.getenv('HARBOR_READING_FIXTURES')
    def sample(model):
        if model=='gpt-realtime-2.1':
            path=Path(readings)/'marin.wav' if readings else runtime/'sample'/'line.wav'
            return 'data:audio/wav;base64,'+base64.b64encode(path.read_bytes()).decode()
        if fixtures:
            raw=(Path(fixtures)/(model+'.mp3')).read_bytes()
            return 'data:audio/mpeg;base64,'+base64.b64encode(raw).decode()
        # Offline alternative to provider clips. Pad the conversion by one frame.
        buf=io.BytesIO()
        with wave.open(str(runtime/'sample'/'line.wav'),'rb') as src,wave.open(buf,'wb') as dest:
            dest.setparams(src.getparams())
            audio=src.readframes(src.getnframes())
            if 'sts' in model:
                audio+=bytes(src.getframerate()//30*src.getsampwidth()*src.getnchannels())
            dest.writeframes(audio)
        return 'data:audio/wav;base64,'+base64.b64encode(buf.getvalue()).decode()
    generated=[]
    fail_edit=False
    def handle(route):
        nonlocal fail_edit
        data=route.request.post_data_json if route.request.method=='POST' else {}
        if data.get('op')=='generate':
            if data['kind']=='voices':
                return route.fulfill(json=dict(ok=True,voices=[],models=[],restrictedVoices=True,restrictedModels=True))
            generated.append(data)
            if len(generated)==1:
                return route.fulfill(json=dict(ok=False,message='Test permission denied.'))
            if data['provider']=='openai':
                assert data['model']=='gpt-realtime-2.1' and data['voiceId']=='marin'
                assert data['text']=='There it is!' and 'src' not in data and 'settings' not in data
                return route.fulfill(json=dict(ok=True,src=sample(data['model']),model=data['model'],
                    voiceId='marin',voiceName='marin',transcript='There it is!',provider='openai'))
            return route.fulfill(json=dict(ok=True,src=sample(data['model']),model=data['model'],
                voiceId=data['voiceId'],voiceName='George',provider='elevenlabs'))
        if fail_edit and data.get('op')=='edit':
            fail_edit=False
            return route.fulfill(json=dict(ok=False,message='Test edit failure.'))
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

    click('pilot');click('shot:0');click('audio');click('voices')
    assert page.input_value('#speechProvider')=='openai'
    assert page.input_value('#stockVoice')=='marin'
    page.select_option('#speechProvider','elevenlabs')
    click('fetchvoices')
    assert 'Manual IDs' in page.inner_text('#availability')
    page.fill('#voice','sample-voice')
    page.fill('#voiceLabel','Test actor')
    page.fill('#model','draft-voice')
    page.select_option('#operation','convert')
    page.fill('#model','conversion-model')
    page.locator('#tuning summary').click()
    page.fill('#stability','0.4')
    page.select_option('#operation','tts')
    assert page.input_value('#model')=='draft-voice'
    page.fill('#prompt','There it is!')
    click('generate')
    assert 'permission denied' in page.inner_text('#voiceResult')
    click('cast')
    actor=status()['project']['shots'][0]['actors'][0]
    assert actor['ttsModel']=='draft-voice' and actor['convertModel']=='conversion-model'
    assert actor['casting']['elevenlabs']['convertSettings']['stability']==.4
    click('audio');click('voices');page.select_option('#operation','convert')
    assert page.input_value('#voiceLabel')=='Test actor'
    assert page.input_value('#model')=='conversion-model'
    assert not page.locator('#prompt').is_visible()
    assert page.locator('#speechProvider').is_disabled()
    page.select_option('#operation','tts')
    page.select_option('#speechProvider','openai')
    assert page.input_value('#stockVoice')=='marin' and not page.locator('#elevenVoice').is_visible()
    page.select_option('#speechProvider','elevenlabs')
    page.fill('#voice','JBFqnCBsd6RMkjVDRZzb')
    page.fill('#model','eleven_flash_v2_5')
    page.fill('#prompt','There it is!')
    click('generate')
    use=page.locator('[data-do="usegen"]')
    page.wait_for_selector('[data-do="usegen"]:enabled')
    fail_edit=True
    click('usegen')
    assert 'still available' in page.inner_text('#voiceResult')
    with page.expect_download() as event:
        page.locator('#voiceCopy').click()
    downloaded=base64.b64encode(event.value.path().read_bytes()).decode()
    assert sample('eleven_flash_v2_5').split(',',1)[1]==downloaded
    click('usegen')
    draft=next(c for c in status()['project']['audio'] if c.get('placeholder'))
    assert draft['origin']=='synthetic' and len(generated)==2
    click('undo')
    click('shot:1');click('audio');click('voices')
    original=next(c for c in status()['project']['audio'] if c['id']=='line')
    page.select_option('#speechProvider','elevenlabs')
    page.fill('#voice','JBFqnCBsd6RMkjVDRZzb')
    page.fill('#model','eleven_flash_v2_5')
    page.fill('#prompt','There it is!')
    click('generate')
    assert 'already has dialogue' in page.inner_text('#voiceResult') and len(generated)==2
    click('close')
    source_index=next(i for i,c in enumerate(status()['project']['audio']) if c['id']=='line')
    click('cue:'+str(source_index))
    page.locator('#convertReading').click()
    assert page.input_value('#operation')=='convert' and page.input_value('#speechProvider')=='elevenlabs'
    assert page.locator('#sourceCue').evaluate('e=>e.selectedIndex')==1
    assert page.input_value('#model')=='eleven_multilingual_sts_v2'
    page.fill('#voice','JBFqnCBsd6RMkjVDRZzb')
    click('generate')
    page.wait_for_selector('[data-do="usegen"]:enabled')
    assert generated[-1]['src']==original['src'] and len(generated)==3
    assert page.locator('#sourceCue').is_disabled()
    assert 'Trim and accept' in use.inner_text()
    if fixtures: page.screenshot(path=Path(fixtures)/'review.png')
    page.keyboard.press('Escape')
    assert use.is_visible()
    click('usegen')
    click('save');click('file');click('home');click('open:0')
    project=status()['project']
    line=next(c for c in project['audio'] if c['id']=='line')
    assert line['origin']=='conversion' and line['duration']==72 and line['trim']==0
    assert line['src']==sample('eleven_multilingual_sts_v2') and line['reviewTiming']
    assert line['takes'][0]['src']==original['src'] and line['mouth']
    assert line['acting']==original['acting'] and line['overrides']==original['overrides']
    if fixtures:
        (Path(fixtures)/'converted.json').write_text(json.dumps(project),encoding='utf-8')
    print('Draft retry, overlap protection and trimmed conversion with full take history passed.')
    click('shot:0')
    def read():
        click('audio');click('voices')
        page.select_option('#speechProvider','openai')
        page.fill('#prompt','There it is!')
        click('generate')
        page.wait_for_selector('[data-do="draftgen"]:enabled')
        assert 'Transcript' in page.inner_text('#candidate')
    def reading():
        return next(c for c in status()['project']['audio'] if c.get('provider')=='openai')
    read()
    if readings: page.screenshot(path=Path(readings)/'reading.png')
    click('usegen')
    final=reading()
    assert final['approvedForFinal'] and not final['placeholder'] and final['origin']=='synthetic'
    assert final['transcript']=='There it is!' and final['src']==sample('gpt-realtime-2.1')
    click('audio');click('voices');page.select_option('#operation','convert')
    assert page.input_value('#speechProvider')=='elevenlabs'
    assert page.locator('#sourceCue option').count()==1
    click('close');click('undo')
    read()
    click('draftgen')
    draft=reading()
    assert draft['placeholder'] and len(generated)==5
    click('save');click('file');click('home');click('open:0')
    click('shot:0')
    index=next(i for i,c in enumerate(status()['project']['audio']) if c.get('provider')=='openai')
    click('cue:'+str(index))
    page.locator('#approveReading').click()
    page.wait_for_selector('dialog',state='hidden')
    approved=reading()
    assert approved==dict(draft,placeholder=False,approvedForFinal=True)
    click('undo')
    assert reading()==draft
    click('redo')
    assert reading()==approved
    click('save');click('file');click('home');click('open:0')
    assert reading()==approved and len(generated)==5
    if readings:
        (Path(readings)/'approved.json').write_text(json.dumps(status()['project']),encoding='utf-8')
    print('OpenAI direct acceptance, retained draft approval, Undo, Redo and reopen passed.')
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

