"""Build a new episode in an isolated profile through three routes. Run from studio."""
from pathlib import Path
import functools, http.server, json, os, subprocess, tempfile, threading, time, uuid, base64
from playwright.sync_api import sync_playwright
runtime=Path(os.getenv('HARBOR_TEST_RUNTIME') or (Path(os.environ['LOCALAPPDATA'])/'Harbor Studio/runtime')).resolve()
dist=Path(os.getenv('HARBOR_FRONTEND','apps/editor/dist'))
out=Path(os.getenv('HARBOR_SCREENSHOTS','dist/checks')).resolve()
out.mkdir(exist_ok=True,parents=True)
source=Path('production/fixtures/otter.png').resolve()
assert source.is_file()
uid=lambda:str(uuid.uuid4())
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
def run(bridge,session):
    def call(op,**args):
        request=dict(id=uid(),jsonrpc='2.0',method='tools/call',params=dict(name='studio_'+op,arguments=args))
        bridge.stdin.write((json.dumps(request)+'\n').encode());bridge.stdin.flush()
        result=json.loads(bridge.stdout.readline())['result']['structuredContent']
        assert result['ok'],(op,result.get('message'))
        return result
    def edit(op,**args):
        state=call('status')
        return call(op,projectId=state['projectId'],expectedRevision=state['revision'],requestId=uid(),**args)
    def current():
        return call('inspect',includeMedia=True)['project']
    assert call('status')['version']=='1.1.1'
    with sync_playwright() as w:
        browser=w.chromium.launch(channel='msedge',headless=True)
        page=browser.new_page(viewport={'width':1366,'height':768})
        page.set_default_timeout(8800)
        page.add_init_script('sessionStorage.harbor='+json.dumps(session.read_text()))
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        def click(cmd):
            page.locator('[data-do="'+cmd+'"]:visible').first.click()
            page.wait_for_timeout(320)
        def sound(bus,name):
            click('audio');page.select_option('#bus',bus)
            page.fill('#soundPath',str(runtime/'sample'/name))
            click('frompath');page.wait_for_selector('dialog',state='hidden')
            page.wait_for_timeout(400)
        def still(name):
            page.wait_for_timeout(450)
            page.screenshot(path=out/(name+'.png'))
        page.goto('http://127.0.0.1:5180')
        click('new');page.fill('#title','Dockside');click('create')
        page.wait_for_selector('#stage')
        click('panel:Shot');page.select_option('#bg','pier');click('setshot')
        click('dock:Library');click('asset:0');click('panel:Direct')
        page.fill('#x','480');click('key')
        sound('dialogue','line.wav')
        click('record');page.wait_for_selector('#envelope');still('dockside-record');click('close')
        click('next')
        for _ in range(23):page.keyboard.press('ArrowRight')
        assert '24 /' in page.inner_text('#local'),page.inner_text('#local')
        page.select_option('#expression','happy');page.wait_for_timeout(450)
        click('record');page.wait_for_selector('#envelope');click('close')
        assert '24 /' in page.inner_text('#local')
        click('dock:Shots');click('add');click('panel:Shot')
        page.select_option('#bg','pier');click('setshot')
        click('dock:Library');click('import')
        page.fill('#charname','Reed')
        page.set_input_files('#v0',str(source))
        page.wait_for_function("document.querySelector('#art0').naturalWidth>0")
        click('addart')
        assert page.locator('#arm:visible').count()==0
        page.fill('#x','1350');page.fill('#scale','1.3');click('key')
        sound('sfx','sfx.wav')
        click('camera')
        page.fill('#zoom','1.1');click('setcam')
        click('next')
        for _ in range(79):page.keyboard.press('ArrowRight')
        assert '80 /' in page.inner_text('#local')
        page.fill('#pan','210');page.fill('#zoom','1.2');click('setcam')
        click('dock:Shots');click('save')
        page.wait_for_selector('#toast',state='hidden')
        still('dockside')
        page.set_viewport_size(dict(width=900,height=600))
        still('compact')
        click('file');click('home');click('open:0')
        page.wait_for_selector('#stage')
        manual=current()
        assert len(manual['shots'])==len(manual['audio'])==2
        assert not errors,errors
        browser.close()
    print('Fresh episode via editor, dialogue, return to frame 24, PNG import, camera and reopen passed')
    # Build each other route independently, measuring the same source takes.
    def actor(name,kind):
        return dict(id=uid(),name=name,kind=kind,x=960,y=930,scale=1,rotation=0,view='right',keys=[],clips=[],attach=[],cels=[])
    tavi=actor('Tavi','tavi')
    otter=actor('Reed','image')
    image='data:image/png;base64,'+base64.b64encode(source.read_bytes()).decode()
    otter.update(src=image,view='front',views={'front':{'src':image}})
    def shot(name,bg,actors):
        return dict(id=uid(),name=name,background=bg,actors=actors,camera=dict(x=0,y=0,zoom=1,keys=[]),duration=96)
    shots=[shot('Shot 01','pier',[tavi]),shot('Shot 02','pier',[otter])]
    base=dict(width=1920,height=1080,fps=24,mix={},notes=[])
    audio=[]
    for i,(bus,name) in enumerate([('dialogue','line.wav'),('sfx','sfx.wav')]):
        src='data:audio/wav;base64,'+base64.b64encode((runtime/'sample'/name).read_bytes()).decode()
        assert src==manual['audio'][i]['src']
        meta=json.loads(subprocess.check_output([runtime/'node.exe','--input-type=module','-e',
            "import {analyze} from './media.mjs';import fs from 'node:fs';console.log(JSON.stringify(await analyze(fs.readFileSync(0,'utf8'),24)))"],input=src.encode(),cwd=runtime))
        audio.append(dict(id=uid(),name=name,bus=bus,src=src,shotId=shots[i]['id'],actorId=tavi['id'] if i==0 else None,start=0,trim=0,speed=1,gain=1,**meta))
    call('create',project=dict(**base,id=uid(),name='Dockside directed',shots=shots,audio=audio),requestId=uid())
    for i,frame,pose in [(0,0,dict(x=480)),(0,24,dict(expression='happy')),(1,0,dict(x=1350,scale=1.3))]:
        who=shots[i]['actors'][0]
        edit('pose',shotId=shots[i]['id'],actorId=who['id'],frame=frame,pose=pose)
        who['keys'].append(dict(frame=frame,**pose))
    edit('camera',shotId=shots[1]['id'],frame=0,camera=dict(x=0,y=0,zoom=1.1))
    shots[1]['camera']['keys']=[dict(frame=0,x=0,y=0,zoom=1.1)]
    edit('camera',shotId=shots[1]['id'],frame=80,camera=dict(x=210,y=0,zoom=1.2))
    shots[1]['camera']['keys'].append(dict(frame=80,x=210,y=0,zoom=1.2))
    directed=current()
    call('create',project=dict(**base,id=uid(),name='Dockside plan',shots=[shot('Blank','blank',[])],audio=[]),requestId=uid())
    plan=dict(version=1,fps=24,replace=True,shots=shots,audio=audio)
    edit('plan',plan=plan,dryRun=True)
    edit('plan',plan=plan)
    bulk=current()
    routes=[manual,directed,bulk]
    assert len({p['id'] for p in routes})==3
    for p in routes:
        assert [s['duration'] for s in p['shots']]==[96,96]
        for ref,event in zip(audio,p['audio'],strict=True):
            for k in ['src','bus','start','trim','speed','gain','duration','mouth']:
                assert ref[k]==event[k],k
    check="""
import fs from 'node:fs'
import {draw,prepare} from './visual.mjs'
import {loadRaster} from './decode.mjs'
import {createCanvas} from '@napi-rs/canvas'
const routes=JSON.parse(fs.readFileSync(0,'utf8'))
const views=await Promise.all(routes.map(async p=>{const canvas=createCanvas(480,270),ctx=canvas.getContext('2d'),art=await prepare(p,loadRaster)
return f=>{draw(ctx,{...p,width:480,height:270},f,art);return canvas.data()}}))
for(let f=0;f<192;f++){const [a,b,c]=views.map(view=>view(f));if(!a.equals(b)||!a.equals(c))throw Error('Frame mismatch at '+f)}
"""
    subprocess.run([runtime/'node.exe','--input-type=module','-e',check],input=json.dumps(routes).encode(),cwd=runtime,check=True)
    print('Manual, MCP and bulk matched all 192 frames at 480 x 270, source audio, timing, gain and mouth keys')
    name='Dockside'
    dest=Path(os.environ.get('HARBOR_DEMO_OUTPUT',str(session.parent/'out'))).resolve()
    dest.mkdir(exist_ok=True,parents=True)
    call('open',projectId=manual['id'])
    archive=call('zip',projectId=manual['id'],expectedRevision=call('status')['revision'],outputDir=str(dest))
    call('unzip',path=archive['path'],asNew=True,requestId=uid())
    restored=current()
    assert restored['id']!=manual['id'] and restored['shots']==manual['shots'] and restored['audio']==manual['audio']
    task=edit('render',preset='final',outputDir=str(dest))
    for _ in range(180):
        job=next(j for j in call('status')['jobs'] if j['id']==task['jobId'])
        if job['state'] in ('failed','completed','cancelled'):break
        time.sleep(.5)
    assert job['state']=='completed',job.get('message')
    for ext,src in [('mp4',job['result']['path']),('zip',archive['path'])]:
        target=dest/(name+'.'+ext)
        if Path(src).resolve()!=target.resolve():Path(src).replace(target)
    (dest/'Dockside.plan.json').write_text(json.dumps(plan),encoding='utf8')
    (dest/'verification.json').write_text(json.dumps(job['result']['verification'],indent=2),encoding='utf8')
    print('ZIP restored with distinct ID, shots and audio intact. Exported the restored project at 1080p24.')
with tempfile.TemporaryDirectory(prefix='HarborRoutes-') as folder, http.server.ThreadingHTTPServer(('127.0.0.1',5180),functools.partial(Quiet,directory=str(dist))) as server:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    env=dict(os.environ,HARBOR_HOME=folder,OPENAI_API_KEY='',ELEVENLABS_API_KEY='')
    session=Path(folder)/'session.json'
    host=subprocess.Popen([runtime/'node.exe',runtime/'host.mjs',str(os.getpid())],env=env)
    try:
        for _ in range(200):
            if session.exists():break
            time.sleep(.05)
        assert json.loads(session.read_text())['pid']==host.pid
        bridge=subprocess.Popen([runtime/'node.exe',runtime/'mcp.mjs'],env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE)
        try:run(bridge,session)
        finally:bridge.stdin.close();bridge.wait(timeout=8)
    finally:
        server.shutdown();host.terminate();host.wait(timeout=6)

